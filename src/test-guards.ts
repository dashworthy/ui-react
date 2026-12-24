/*
 * For tests: the walkers behind src/test-guards.test.ts, which keep the
 * suite's own clocks honest. Test-only: no entry imports it.
 */
import ts from 'typescript';

/** Parses a test file's text, as TSX when its name ends in x. */
export function parseTest(name: string, text: string): ts.SourceFile {
    return ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

/** How much sooner than a test's own timeout a wait, a child process or a vm may give up: by then only a hang is left. */
export const WAIT_MARGIN = 20_000;

const walk = (node: ts.Node, visit: (node: ts.Node) => void) => {
    visit(node);
    ts.forEachChild(node, (child) => walk(child, visit));
};
const lineOf = (source: ts.SourceFile, node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1;

/** The number a literal such as 120_000 stands for, or null for anything else. */
const literal = (node: ts.Node | undefined) => (node !== undefined && ts.isNumericLiteral(node) ? Number(node.text.replaceAll('_', '')) : null);

/** The lines of a file that give a test, suite, child process or vm less time than `limit`. */
export function timeoutsIn(source: ts.SourceFile, limit: number): number[] {
    const found = new Set<number>();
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
        ts.isIdentifier(node) ? node.text : ts.isPropertyAccessExpression(node) || ts.isCallExpression(node) ? rootOf(node.expression) : null;

    walk(source, (node) => {
        if (
            ts.isCallExpression(node) &&
            ['it', 'test', 'describe', 'suite'].includes(rootOf(node.expression) ?? '') &&
            node.arguments.some((argument) => ts.isArrowFunction(argument) || ts.isFunctionExpression(argument))
        ) {
            const timeout = valueOf(node.arguments.at(-1));

            if (timeout !== null && timeout <= limit) {
                found.add(lineOf(source, node.arguments.at(-1)!));
            }
        }

        if (ts.isPropertyAssignment(node) && node.name.getText() === 'timeout') {
            const timeout = valueOf(node.initializer);

            if (timeout !== null && timeout < limit) {
                found.add(lineOf(source, node));
            }
        }
    });

    return [...found];
}

/** The lines of a file that read a clock. */
export function clockReadsIn(source: ts.SourceFile): number[] {
    const clocks = ['performance.now', 'process.cpuUsage', 'process.hrtime', 'process.threadCpuUsage'];
    const found = new Set<number>();

    walk(source, (node) => {
        if (ts.isPropertyAccessExpression(node) && clocks.includes(node.getText())) {
            found.add(lineOf(source, node));
        }
    });

    return [...found];
}
