import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { clockReadsIn, parseTest, timeoutsIn, WAIT_MARGIN } from './test-guards';

const ROOT = resolve(__dirname, '..');

/** The testTimeout the fixtures are checked against. */
const LIMIT = 120_000;

/** The lines of a fixture that end in `// refused`. */
const refusedIn = (code: string) => code.split('\n').flatMap((line, at) => (line.trimEnd().endsWith('// refused') ? [at + 1] : []));

describe('timeoutsIn', () => {
    it.each([
        ['a timeout worked out from a const', `const MINUTE = 60_000;\nit('a', () => {}, MINUTE / 2); // refused`],
        ['a timeout as a product', `it('a', () => {}, 60 * 1000); // refused`],
        ['a timeout in parentheses', `it('a', () => {}, (5_000)); // refused`],
        ['a timeout cast as const', `it('a', () => {}, 5_000 as const); // refused`],
        ['a timeout as long as testTimeout, which is there only to raise it', `it('a', () => {}, 120_000); // refused`],
        ['it under another name', `const check = it;\ncheck('a', () => {}, 5_000); // refused`],
        ['it imported under another name', `import { it as check } from 'vitest';\ncheck('a', () => {}, 5_000); // refused`],
        ['it from a namespace import', `import * as vitest from 'vitest';\nvitest.it('a', () => {}, 5_000); // refused`],
        ['a test made by test.extend', `const slow = test.extend({});\nslow('a', () => {}, 5_000); // refused`],
        ['a test function passed by name', `const body = () => {};\nit('a', body, 5_000); // refused`],
        ['a table test', `it.each([1])('a %i', () => {}, 5_000); // refused`],
        ['a suite', `describe('a', () => {}, 60 * 1000); // refused`],
        ['a timeout the guard cannot work out', `it('a', () => {}, someCall()); // refused`],
        ["a parameter's default, which a caller can change", `function within(ms = 120_000) {\n    return spawnSync('node', [], { timeout: ms }); // refused\n}`],
        ['shorthand options', `{\n    const timeout = 5_000;\n\n    it('a', { timeout }, () => {}); // refused\n}`],
        ['options under testTimeout', `it('a', { timeout: 60_000 }, () => {}); // refused`],
        [
            'a name declared twice, the low one first',
            `{\n    const limit = 5_000;\n\n    it('a', () => {}, limit); // refused\n}\n{\n    const limit = 200_000;\n\n    void limit;\n}`,
        ],
        ['a hook', `beforeAll(async () => {}, 5_000); // refused`],
        ['a hook under another name', `const setUp = beforeEach;\nsetUp(() => {}, 5_000); // refused`],
        ['a hook given options', `afterEach(() => {}, { timeout: 5_000 }); // refused`],
        ['vi.setConfig', `vi.setConfig({ testTimeout: 5_000 }); // refused`],
        ['vi.setConfig for hooks', `vi.setConfig({ hookTimeout: 10_000 }); // refused`],
        ['vi.waitFor given a number', `await vi.waitFor(() => {}, 5_000); // refused`],
        ['vi.waitUntil given options', `await vi.waitUntil(() => true, { timeout: 5_000 }); // refused`],
        ['vi.waitFor given no timeout, which gives up after 1 s', `await vi.waitFor(() => {}); // refused`],
        ['vi.waitFor given options with no timeout', `await vi.waitFor(() => {}, { interval: 50 }); // refused`],
        ['expect.poll given no timeout, which gives up after 1 s', `await expect.poll(() => 1).toBe(1); // refused`],
        ['vi.setConfig given settings the guard cannot see', `vi.setConfig(settings); // refused`],
        ['options spread from elsewhere', `it('a', { ...options }, () => {}); // refused`],
        [
            'configure given settings the guard cannot see',
            `import { configure } from '@testing-library/react';\n\nconfigure((settings) => settings); // refused`,
        ],
        ["findBy*'s own wait", `await screen.findByText('a', {}, { timeout: 3_000 }); // refused`],
        ['waitFor given options spread from elsewhere', `await waitFor(() => {}, { ...waitOptions }); // refused`],
        ['waitFor given options from elsewhere', `await waitFor(() => {}, waitOptions); // refused`],
        ['waitFor through a namespace import, given options from elsewhere', `import * as rtl from '@testing-library/react';\n\nawait rtl.waitFor(() => {}, waitOptions); // refused`],
        ['waitForElementToBeRemoved given options from elsewhere', `await waitForElementToBeRemoved(() => null, waitOptions); // refused`],
        ['findBy* given wait options from elsewhere', `await screen.findByText('a', undefined, waitOptions); // refused`],
        ['findAllBy* given wait options spread from elsewhere', `await canvas.findAllByRole('row', {}, { ...waitOptions }); // refused`],
        [
            "a story's play function giving waitFor 1 s",
            `export const Saves: Story = {\n    play: async ({ canvasElement }) => {\n        await waitFor(() => expect(canvasElement).toBeVisible(), { timeout: 1_000 }); // refused\n    },\n};`,
        ],
        ['a child process', `spawnSync('node', [], { timeout: 15_000 }); // refused`],
        ['a vm given a timeout the guard cannot work out', `vm.runInContext(code, sandbox, { timeout: Number(process.env.MS) }); // refused`],
        ['the wait findBy* and waitFor get, as vitest.setup.ts gave it', `configure({ asyncUtilTimeout: 5000 }); // refused`],
        ['the wait findBy* and waitFor get, as long as a test, which then times out first', `configure({ asyncUtilTimeout: 120_000 }); // refused`],
        ['an allow comment that gives no reason', `const step = { name: 'build', timeout: 30 }; // test-timing: allow timeout // refused`],
    ])('refuses %s', (_form, code) => {
        expect(timeoutsIn(parseTest('fixture.test.ts', code), LIMIT)).toEqual(refusedIn(code));
    });

    it.each([
        ['a test with no timeout of its own', `it('a', () => {});`],
        ['a test given longer than testTimeout', `it('a', () => {}, 300_000);`],
        ['a timeout worked out from a const', `const MINUTE = 60_000;\nit('a', () => {}, 5 * MINUTE);`],
        ['options given longer than testTimeout', `it('a', { timeout: 300_000 }, () => {});`],
        ['a hook given longer than testTimeout', `beforeAll(async () => {}, 300_000);`],
        ['a child process given as long as a test', `spawnSync('node', [], { timeout: 120_000 });`],
        ['a wait that gives up just before the test would', `await vi.waitFor(() => {}, 100_000);`],
        ['expect.poll given as long', `await expect.poll(() => 1, { timeout: 100_000, interval: 50 }).toBe(1);`],
        ['waitFor given no options, which waits as long as vitest.setup.ts says', `await waitFor(() => {});`],
        ['waitFor given options written out, with no timeout', `await waitFor(() => {}, { interval: 20 });`],
        ['findBy* given matcher options from elsewhere, which hold no wait', `await screen.findByText('a', matcherOptions);`],
        ['a short wait with an allow comment', `// test-timing: allow timeout, a fixture of the guard's own\nawait waitFor(() => {}, { timeout: 5_000 });`],
        ['a vm given a const', `const ms = 120_000;\n\nfunction within() {\n    return vm.runInContext(code, sandbox, { timeout: ms });\n}`],
        ['a name declared twice, the low one in another block', `const limit = 200_000;\n{\n    const limit = 5_000;\n\n    void limit;\n}\nit('a', () => {}, limit);`],
        ['the wait findBy* and waitFor get, given up just before the test would', `configure({ asyncUtilTimeout: 100_000 });`],
        ['a delay, which bounds nothing', `await new Promise((done) => setTimeout(done, 20));`],
        ['a table test with no timeout', `describe.each([[1]])('a %i', () => {});`],
        ['a data key, allowed on the line above', `// test-timing: allow timeout, a step's own setting in sample data\nconst step = { name: 'build', timeout: 30 };`],
        ['a data key, allowed on its own line', `const step = { name: 'build', timeout: 30 }; // test-timing: allow timeout, sample data`],
    ])('allows %s', (_form, code) => {
        expect(timeoutsIn(parseTest('fixture.test.ts', code), LIMIT)).toEqual([]);
    });
});

describe('clockReadsIn', () => {
    it.each([
        ['performance.now', `performance.now(); // refused`],
        ['performance through globalThis', `globalThis.performance.now(); // refused`],
        ['performance through window', `window.performance.now(); // refused`],
        ['performance imported under another name', `import { performance as perf } from 'node:perf_hooks';\n\nperf.now(); // refused`],
        ['performance under another name', `const perf = performance;\n\nperf.now(); // refused`],
        ['performance destructured from globalThis', `const { performance: clock } = globalThis;\n\nclock.now(); // refused`],
        ['now destructured from performance', `const { now } = performance; // refused\n\nnow();`],
        ['performance with optional chaining', `performance?.now(); // refused`],
        ['performance and now on two lines', `performance // refused\n    .now();`],
        ['a reference to performance.now that does not call it', `expect(performance.now).toBeTypeOf('function'); // refused`],
        ['Date.now', `Date.now(); // refused`],
        ['Date.now through globalThis', `globalThis.Date.now(); // refused`],
        ['a new Date with no time given', `const at = new Date(); // refused`],
        ['Date called as a function', `const at = Date(); // refused`],
        ['process.hrtime', `process.hrtime.bigint(); // refused`],
        ['process.hrtime by its name as a string', `process['hrtime'](); // refused`],
        ['hrtime imported from node:process', `import { hrtime } from 'node:process'; // refused\n\nhrtime.bigint();`],
        ['process imported under another name', `import proc from 'node:process';\n\nproc.cpuUsage(); // refused`],
        ['cpuUsage destructured from process', `const { cpuUsage } = process; // refused`],
        ['process.threadCpuUsage', `process.threadCpuUsage(); // refused`],
        ['process.resourceUsage', `const { userCPUTime } = process.resourceUsage(); // refused`],
        ['process.uptime', `process.uptime(); // refused`],
        ['an allow comment that gives no reason', `Date.now(); // test-timing: allow clock // refused`],
    ])('refuses %s', (_form, code) => {
        expect(clockReadsIn(parseTest('fixture.test.ts', code))).toEqual(refusedIn(code));
    });

    it.each([
        ['a spy on performance.now, which reads no clock', `vi.spyOn(performance, 'now').mockReturnValue(0);`],
        ['fake timers that fake performance', `vi.useFakeTimers({ toFake: ['performance'] });`],
        ['a now on some other object', `const clickClock = { now: () => 0 };\n\nclickClock.now();`],
        ['a clock read inside a string', `const script = 'call.copy = Date.now()';`],
        ['a given date', `const at = new Date('2024-01-01');\nconst ms = Date.parse('2024-01-01') + Date.UTC(2024, 0, 1);`],
        ["process's other members", `const ci = process.env.CI;\nconst platform = process.platform;`],
        ['CPU time through src/test-timing.ts', `expect(cpuMs(() => work())).toBeLessThan(50);`],
        ['a read allowed on the line above', `// test-timing: allow clock, checks the clock is there without reading it\nexpect(performance.now).toBeTypeOf('function');`],
        ['a read allowed on its own line', `process.threadCpuUsage(); // test-timing: allow clock, the helper's own test`],
    ])('allows %s', (_form, code) => {
        expect(clockReadsIn(parseTest('fixture.test.ts', code))).toEqual([]);
    });
});

/*
 | A test on a busy machine takes many times as long as alone, so the suite
 | bounds no test by the wall clock. Its own bounds on time are in CPU time,
 | read by src/test-timing.ts alone, and the wall clock stops only a test or
 | a call that hangs: no test, hook or wait gives itself less time than
 | testTimeout, bar the margin a wait needs to fail with its own message.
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
    /* vitest.setup.ts runs before every test file. */
    const files = [...testFiles(join(ROOT, 'src')), ...testFiles(join(ROOT, 'scripts')), join(ROOT, 'vitest.setup.ts')];
    /*
     | The files whose timeouts are read: those, and the stories, whose play
     | functions src/stories.test.tsx runs as tests, and the fixture helpers
     | that tests import. Stories show times that they read from Date.now(),
     | so their clocks are not read.
     */
    const timedFiles = [
        ...files,
        ...readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
            .filter((path) => /\.stories\.tsx$|-fixtures\.tsx?$/.test(path))
            .map((path) => join(ROOT, 'src', path)),
    ];
    const read = (file: string) => parseTest(file, readFileSync(file, 'utf8'));
    /** The number that a file sets `key` to, by a literal: undefined where it sets none, NaN where it sets something else. */
    const setting = (file: string, key: string): number | undefined => {
        let value: number | undefined;
        const visit = (node: ts.Node) => {
            if (ts.isPropertyAssignment(node) && node.name.getText() === key) {
                value = ts.isNumericLiteral(node.initializer) ? Number(node.initializer.text.replaceAll('_', '')) : Number.NaN;
            }

            ts.forEachChild(node, visit);
        };

        visit(read(join(ROOT, file)));

        return value;
    };
    const limit = setting('vitest.config.ts', 'testTimeout')!;

    it('sets a testTimeout', () => {
        expect(limit).toBeGreaterThan(0);
    });

    it('gives a hook as long as a test', () => {
        expect(setting('vitest.config.ts', 'hookTimeout')).toBeGreaterThanOrEqual(limit);
    });

    it('lets findBy* and waitFor wait until just before the test would time out', () => {
        const wait = setting('vitest.setup.ts', 'asyncUtilTimeout');

        expect(wait).toBeGreaterThanOrEqual(limit - WAIT_MARGIN);
        expect(wait).toBeLessThan(limit);
    });

    it('reads the timeouts in the stories, whose play functions run as tests, and in the fixture helpers that tests import', () => {
        const shared = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
            .filter((path) => /\.stories\.tsx$|-fixtures\.tsx?$/.test(path))
            .map((path) => join(ROOT, 'src', path));

        expect(shared.length).toBeGreaterThan(0);
        expect(timedFiles).toEqual(expect.arrayContaining(shared));
    });

    it('gives no test, hook, wait, child process or vm less time than testTimeout', () => {
        const found = timedFiles.flatMap((file) => timeoutsIn(read(file), limit).map((line) => `${relative(ROOT, file)}:${line}`));

        expect(found.join('\n')).toBe('');
    });

    it('reads no clock but the CPU time that src/test-timing.ts reads', () => {
        const found = files
            .filter((file) => file !== join(ROOT, 'src', 'test-timing.ts'))
            .flatMap((file) => clockReadsIn(read(file)).map((line) => `${relative(ROOT, file)}:${line}`));

        expect(found.join('\n')).toBe('');
    });
});
