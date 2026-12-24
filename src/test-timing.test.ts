import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cpuMs, leastCpuMs } from './test-timing';

const ROOT = resolve(__dirname, '..');

/** Makes process.threadCpuUsage give these readings in microseconds, user and system, one per call. */
function readings(...times: Array<[number, number]>): void {
    const next = [...times];

    vi.spyOn(process, 'threadCpuUsage').mockImplementation(() => {
        const [user, system] = next.shift()!;

        return { user, system };
    });
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('cpuMs', () => {
    it("counts the thread's user and system time, in milliseconds", () => {
        readings([1_000, 500], [3_000, 1_750]);

        expect(cpuMs(() => undefined)).toBe(3.25);
    });

    it('counts no time that the thread spends waiting', () => {
        const waited = new Int32Array(new SharedArrayBuffer(4));

        expect(cpuMs(() => Atomics.wait(waited, 0, 0, 200))).toBeLessThan(50);
    });

    it.each([
        ['an async function', async () => undefined],
        ['work that gives back a promise', () => Promise.resolve(1)],
        ["work that gives back a thenable, as React's act does", () => ({ then: (done: () => void) => done() })],
    ])('refuses %s, whose work goes on after it returns, so only its start would be timed', (_case, work) => {
        expect(() => cpuMs(work as () => void)).toThrow(TypeError);
        expect(() => leastCpuMs(2, () => undefined, work as () => void)).toThrow(TypeError);
    });

    it('counts the time that the thread spends working', () => {
        const until = (ms: number) => () => {
            const { user, system } = process.threadCpuUsage();
            const started = (user + system) / 1_000;

            for (;;) {
                const now = process.threadCpuUsage();

                if ((now.user + now.system) / 1_000 - started >= ms) {
                    return;
                }
            }
        };

        expect(cpuMs(until(20))).toBeGreaterThanOrEqual(20);
    });
});

describe('leastCpuMs', () => {
    it('runs the pieces of work in turn, round after round', () => {
        const ran: string[] = [];

        leastCpuMs(3, () => ran.push('a'), () => ran.push('b'));

        expect(ran).toEqual(['a', 'b', 'a', 'b', 'a', 'b']);
    });

    it('gives the least time of each piece over the rounds', () => {
        // a takes 5, 2 and 4 ms; b takes 7, 9 and 6.
        readings([0, 0], [5_000, 0], [5_000, 0], [12_000, 0], [12_000, 0], [14_000, 0], [14_000, 0], [23_000, 0], [23_000, 0], [27_000, 0], [27_000, 0], [33_000, 0]);

        expect(leastCpuMs(3, () => undefined, () => undefined)).toEqual([2, 6]);
    });
});

/*
 | A test on a busy machine takes many times as long as alone, so the suite
 | bounds no test by the wall clock. Its own bounds on time are in CPU time,
 | read by src/test-timing.ts alone, and the wall clock stops only a test or
 | a call that hangs: no test gives itself less time than testTimeout.
 */
describe("the suite's clocks", () => {
    /** The files vitest runs as tests (vitest.config.ts's include), and the test helpers in src/. */
    const testFiles = (dir: string): string[] =>
        readdirSync(dir).flatMap((name) => {
            const path = join(dir, name);

            if (statSync(path).isDirectory()) {
                return testFiles(path);
            }

            return /\.test\.tsx?$/.test(name) || (dir === join(ROOT, 'src') && /^test-[\w-]+\.tsx?$/.test(name)) ? [path] : [];
        });
    const files = [...testFiles(join(ROOT, 'src')), ...testFiles(join(ROOT, 'scripts'))];
    const parse = (file: string) =>
        ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const where = (source: ts.SourceFile, node: ts.Node) => `${relative(ROOT, source.fileName)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
    const walk = (node: ts.Node, visit: (node: ts.Node) => void) => {
        visit(node);
        ts.forEachChild(node, (child) => walk(child, visit));
    };
    /** The number a literal such as 120_000 stands for, or null for anything else. */
    const literal = (node: ts.Node | undefined) => (node !== undefined && ts.isNumericLiteral(node) ? Number(node.text.replaceAll('_', '')) : null);

    it('gives no test, suite, child process or vm less time than testTimeout', () => {
        const config = parse(join(ROOT, 'vitest.config.ts'));
        let limit: number | null = null;

        walk(config, (node) => {
            if (ts.isPropertyAssignment(node) && node.name.getText() === 'testTimeout') {
                limit = literal(node.initializer);
            }
        });

        expect(limit).toBeGreaterThan(0);

        const most = limit!;
        const found = new Set<string>();

        for (const file of files) {
            const source = parse(file);
            /* Names given a number where they are declared: a const, or a parameter's default. */
            const named = new Map<string, number>();

            walk(source, (node) => {
                if ((ts.isVariableDeclaration(node) || ts.isParameter(node)) && ts.isIdentifier(node.name) && literal(node.initializer) !== null) {
                    named.set(node.name.text, literal(node.initializer)!);
                }
            });

            const valueOf = (node: ts.Node | undefined) => (node !== undefined && ts.isIdentifier(node) ? (named.get(node.text) ?? null) : literal(node));
            /* The name a test call starts from: it in it.each(table)(name, fn, timeout). */
            const rootOf = (node: ts.Expression): string | null =>
                ts.isIdentifier(node)
                    ? node.text
                    : ts.isPropertyAccessExpression(node) || ts.isCallExpression(node)
                      ? rootOf(node.expression)
                      : null;

            walk(source, (node) => {
                if (
                    ts.isCallExpression(node) &&
                    ['it', 'test', 'describe', 'suite'].includes(rootOf(node.expression) ?? '') &&
                    node.arguments.some((argument) => ts.isArrowFunction(argument) || ts.isFunctionExpression(argument))
                ) {
                    // A test's own timeout is there only to raise testTimeout.
                    const timeout = valueOf(node.arguments.at(-1));

                    if (timeout !== null && timeout <= most) {
                        found.add(where(source, node.arguments.at(-1)!));
                    }
                }

                if (ts.isPropertyAssignment(node) && node.name.getText() === 'timeout') {
                    const timeout = valueOf(node.initializer);

                    if (timeout !== null && timeout < most) {
                        found.add(where(source, node));
                    }
                }
            });
        }

        expect([...found].join('\n')).toBe('');
    });

    it('reads no clock but the CPU time that src/test-timing.ts reads', () => {
        const clocks = ['performance.now', 'process.cpuUsage', 'process.hrtime', 'process.threadCpuUsage'];
        const own = [join(ROOT, 'src', 'test-timing.ts'), join(ROOT, 'src', 'test-timing.test.ts')];
        const found = files
            .filter((file) => !own.includes(file))
            .flatMap((file) => {
                const source = parse(file);
                const reads: string[] = [];

                walk(source, (node) => {
                    if (ts.isPropertyAccessExpression(node) && clocks.includes(node.getText())) {
                        reads.push(`${where(source, node)} ${node.getText()}`);
                    }
                });

                return reads;
            });

        expect(found.join('\n')).toBe('');
    });
});
