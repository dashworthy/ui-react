/*
 * For tests: the walkers behind src/test-guards.test.ts, which keep the
 * suite's own clocks honest. Each fails closed: a timeout it cannot work
 * out as a number, or a wait left at its default of 1 s, is refused, and a
 * clock is matched by the member read, whatever names the object it is
 * read from. Where a finding is not a
 * timeout or a clock, as with a `timeout` key in sample data, a comment on
 * that line or the line above allows it, and must say why:
 *
 *     // test-timing: allow timeout, a step's own setting in sample data
 *     // test-timing: allow clock, checks the clock is there without reading it
 *
 * Test-only: no entry imports it.
 */
import ts from 'typescript';

/** Parses a test file's text, as TSX when its name ends in x. */
export function parseTest(name: string, text: string): ts.SourceFile {
    return ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

/** How much sooner than a test's own timeout a wait, a child process or a vm may give up: by then only a hang is left. */
export const WAIT_MARGIN = 20_000;

const HOOKS = ['beforeAll', 'beforeEach', 'afterAll', 'afterEach', 'aroundAll', 'aroundEach', 'onTestFinished', 'onTestFailed'];
/** What each name vitest exports that takes a timeout stands for. */
const VITEST = new Map<string, 'test' | 'hook' | 'vi'>([
    ...['it', 'test', 'describe', 'suite'].map((name) => [name, 'test'] as const),
    ...HOOKS.map((name) => [name, 'hook'] as const),
    ['vi', 'vi'],
]);
const PROCESS_CLOCKS = ['hrtime', 'cpuUsage', 'threadCpuUsage', 'resourceUsage', 'uptime'];

const walk = (node: ts.Node, visit: (node: ts.Node) => void) => {
    visit(node);
    ts.forEachChild(node, (child) => walk(child, visit));
};
const lineOf = (source: ts.SourceFile, node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1;

/** An expression without the parentheses, casts and `!` around it. */
const bare = (node: ts.Expression): ts.Expression =>
    ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node) || ts.isTypeAssertionExpression(node)
        ? bare(node.expression)
        : node;

/** The text of a property's name, or null where it is computed. */
const nameOf = (name: ts.PropertyName | ts.BindingName | undefined): string | null =>
    name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) ? name.text : null;

/** The member that an access reads: now in performance.now, performance?.now and performance['now']. */
const memberOf = (node: ts.Node): { object: ts.Expression; name: string } | null => {
    if (ts.isPropertyAccessExpression(node)) {
        return { object: node.expression, name: node.name.text };
    }

    return ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) ? { object: node.expression, name: node.argumentExpression.text } : null;
};

/** The names a declaration binds: the one name, or each name in a pattern. */
const boundBy = (name: ts.BindingName): string[] =>
    ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((element) => (ts.isBindingElement(element) ? boundBy(element.name) : []));

/** Whether a comment on the finding's line, or the line above, allows it, and says why. */
const allowed = (source: ts.SourceFile, line: number, what: 'timeout' | 'clock') => {
    const lines = source.text.split('\n');
    const comment = new RegExp(`//\\s*test-timing: allow ${what}, \\S`);

    return [lines[line - 1], lines[line - 2]].some((text) => text !== undefined && comment.test(text));
};

const findings = (source: ts.SourceFile, lines: Set<number>, what: 'timeout' | 'clock') =>
    [...lines].filter((line) => !allowed(source, line, what)).sort((a, b) => a - b);

/**
 * What a name is bound to where it is used, by the scope it is used in: the
 * declaration when it is a const with a value, 'other' when it is bound some
 * other way (a parameter, a let, an import, a function), and undefined when
 * this file does not bind it.
 */
function bindingOf(id: ts.Identifier): ts.VariableDeclaration | 'other' | undefined {
    const name = id.text;

    for (let at: ts.Node | undefined = id.parent; at !== undefined; at = at.parent) {
        if (ts.isBlock(at) || ts.isSourceFile(at) || ts.isModuleBlock(at) || ts.isCaseClause(at) || ts.isDefaultClause(at)) {
            for (const statement of at.statements) {
                if (ts.isVariableStatement(statement)) {
                    const isConst = (statement.declarationList.flags & ts.NodeFlags.Const) !== 0;

                    for (const declaration of statement.declarationList.declarations) {
                        if (boundBy(declaration.name).includes(name)) {
                            return isConst && ts.isIdentifier(declaration.name) && declaration.initializer !== undefined ? declaration : 'other';
                        }
                    }
                } else if (
                    (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) &&
                    statement.name?.text === name
                ) {
                    return 'other';
                } else if (ts.isImportDeclaration(statement) && statement.importClause !== undefined) {
                    const clause = statement.importClause;
                    const bindings = clause.namedBindings;
                    const names = [
                        ...(clause.name ? [clause.name.text] : []),
                        ...(bindings === undefined ? [] : ts.isNamespaceImport(bindings) ? [bindings.name.text] : bindings.elements.map((element) => element.name.text)),
                    ];

                    if (names.includes(name)) {
                        return 'other';
                    }
                }
            }
        }

        if (ts.isFunctionLike(at)) {
            if (at.parameters.some((parameter) => boundBy(parameter.name).includes(name))) {
                return 'other';
            }

            if ((ts.isFunctionExpression(at) || ts.isFunctionDeclaration(at)) && at.name?.text === name) {
                return 'other';
            }
        }

        if (
            (ts.isForStatement(at) || ts.isForInStatement(at) || ts.isForOfStatement(at)) &&
            at.initializer !== undefined &&
            ts.isVariableDeclarationList(at.initializer) &&
            at.initializer.declarations.some((declaration) => boundBy(declaration.name).includes(name))
        ) {
            return 'other';
        }

        if (ts.isCatchClause(at) && at.variableDeclaration !== undefined && boundBy(at.variableDeclaration.name).includes(name)) {
            return 'other';
        }
    }

    return undefined;
}

/**
 * The number an expression stands for, or null where it cannot be worked
 * out from this file alone: literals, a const's value by its scope, and
 * + - * / of those. A parameter, a let or an import can change, so it is
 * not worked out.
 */
function numberOf(node: ts.Expression, resolving: Set<ts.Node> = new Set()): number | null {
    const expression = bare(node);

    if (ts.isNumericLiteral(expression)) {
        return Number(expression.text.replaceAll('_', ''));
    }

    if (ts.isPrefixUnaryExpression(expression) && [ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken].includes(expression.operator)) {
        const value = numberOf(expression.operand, resolving);

        return value === null ? null : expression.operator === ts.SyntaxKind.MinusToken ? -value : value;
    }

    if (ts.isBinaryExpression(expression)) {
        const left = numberOf(expression.left, resolving);
        const right = numberOf(expression.right, resolving);

        if (left === null || right === null) {
            return null;
        }

        switch (expression.operatorToken.kind) {
            case ts.SyntaxKind.AsteriskToken:
                return left * right;
            case ts.SyntaxKind.SlashToken:
                return left / right;
            case ts.SyntaxKind.PlusToken:
                return left + right;
            case ts.SyntaxKind.MinusToken:
                return left - right;
            default:
                return null;
        }
    }

    if (ts.isIdentifier(expression)) {
        const binding = bindingOf(expression);

        /* A const declared from itself, through others, has no value to work out. */
        if (binding === undefined || binding === 'other' || resolving.has(binding)) {
            return null;
        }

        resolving.add(binding);

        const value = numberOf(binding.initializer!, resolving);

        resolving.delete(binding);

        return value;
    }

    return null;
}

/** The names a call starts from: it and each in it.each(table)(name, fn), and vitest and it in vitest.it(name, fn). */
const namesOf = (node: ts.Expression): string[] => {
    const expression = bare(node);

    if (ts.isIdentifier(expression)) {
        return [expression.text];
    }

    if (ts.isPropertyAccessExpression(expression)) {
        const names = namesOf(expression.expression);

        /* /x/.test(s) starts from no name, so it is not a test. */
        return names.length === 0 ? [] : [...names, expression.name.text];
    }

    if (ts.isCallExpression(expression) || ts.isElementAccessExpression(expression)) {
        return namesOf(expression.expression);
    }

    return ts.isTaggedTemplateExpression(expression) ? namesOf(expression.tag) : [];
};

/** The lines of a file that give a test, hook, wait, child process or vm less time than `limit`, or a time it cannot work out. */
export function timeoutsIn(source: ts.SourceFile, limit: number): number[] {
    const found = new Set<number>();
    /* What each name a call can start from stands for in this file: it and its aliases are tests, beforeAll and its aliases are hooks. */
    const kinds = new Map<string, 'test' | 'hook' | 'vi' | 'vitest'>(VITEST);
    const kindOf = (callee: ts.Expression) => {
        const [first, second] = namesOf(callee);
        const kind = first === undefined ? undefined : kinds.get(first);

        return kind === 'vitest' ? (second === undefined ? undefined : VITEST.get(second)) : kind;
    };

    /* Testing Library's configure, under whatever name it is imported. */
    const configures = new Set<string>();

    walk(source, (node) => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text.startsWith('@testing-library/')) {
            const bindings = node.importClause?.namedBindings;

            for (const element of bindings !== undefined && !ts.isNamespaceImport(bindings) ? bindings.elements : []) {
                if ((element.propertyName ?? element.name).text === 'configure') {
                    configures.add(element.name.text);
                }
            }
        }

        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === 'vitest') {
            const bindings = node.importClause?.namedBindings;

            if (bindings !== undefined && ts.isNamespaceImport(bindings)) {
                kinds.set(bindings.name.text, 'vitest');
            } else if (bindings !== undefined) {
                for (const element of bindings.elements) {
                    const kind = VITEST.get((element.propertyName ?? element.name).text);

                    if (kind !== undefined) {
                        kinds.set(element.name.text, kind);
                    }
                }
            }
        }
    });

    /* A const that holds a test, as const check = it or const slow = test.extend({}), is one too; and a const that holds that. */
    for (let grew = true; grew; ) {
        grew = false;

        walk(source, (node) => {
            if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined && !kinds.has(node.name.text)) {
                const kind = kindOf(node.initializer);

                if (kind !== undefined && kind !== 'vi') {
                    kinds.set(node.name.text, kind);
                    grew = true;
                }
            }
        });
    }

    /** Refuses the expression unless it is a number of at least `least`. */
    const atLeast = (node: ts.Expression, least: number) => {
        const value = numberOf(node);

        if (value === null || value < least) {
            found.add(lineOf(source, node));
        }
    };
    /* Options given to a test or a hook, whose timeout is there only to raise testTimeout or hookTimeout. */
    const ownOptions = new Set<ts.Node>();
    /** The settings an argument gives, or null where the guard cannot see them all: not an object written out, or one with a spread. */
    const settingsIn = (node: ts.Expression | undefined) => {
        const settings = node === undefined ? null : bare(node);

        return settings !== null && ts.isObjectLiteralExpression(settings) && !settings.properties.some(ts.isSpreadAssignment) ? settings : null;
    };
    /** Refuses a call unless the argument is settings the guard can see; and, with `key`, that they set it. */
    const sees = (call: ts.CallExpression, node: ts.Expression | undefined, key?: string) => {
        const settings = settingsIn(node);

        if (settings === null || (key !== undefined && !settings.properties.some((property) => nameOf(property.name) === key))) {
            found.add(lineOf(source, node ?? call));
        }
    };

    walk(source, (node) => {
        if (!ts.isCallExpression(node)) {
            return;
        }

        const kind = kindOf(node.expression);
        const member = memberOf(bare(node.expression));
        const [first, second] = node.arguments;

        /* it(name, options, fn), or it(name, fn, timeout), which is refused unless the timeout is a number over testTimeout. */
        if (kind === 'test' && node.arguments.length >= 3) {
            if (ts.isObjectLiteralExpression(bare(second))) {
                sees(node, second);
                ownOptions.add(bare(second));
            } else {
                atLeast(node.arguments.at(-1)!, limit + 1);
            }
        }

        if ((kind === 'hook' || (member !== null && HOOKS.includes(member.name))) && second !== undefined) {
            if (ts.isObjectLiteralExpression(bare(second))) {
                sees(node, second);
                ownOptions.add(bare(second));
            } else {
                atLeast(second, limit + 1);
            }
        }

        /* vi.waitFor, vi.waitUntil and expect.poll give up after 1 s unless they are given longer. */
        if (kind === 'vi' && member !== null && ['waitFor', 'waitUntil'].includes(member.name)) {
            if (second !== undefined && !ts.isObjectLiteralExpression(bare(second))) {
                atLeast(second, limit - WAIT_MARGIN);
            } else {
                sees(node, second, 'timeout');
            }
        }

        if (member?.name === 'poll' && ts.isIdentifier(member.object) && member.object.text === 'expect') {
            sees(node, second, 'timeout');
        }

        /* Testing Library's waits, from @testing-library/* or storybook/test: wait options written out, if any, so their timeout is seen. */
        const callee = bare(node.expression);
        const called = ts.isIdentifier(callee) ? callee.text : kind === 'vi' ? null : (member?.name ?? null);

        if ((called === 'waitFor' || called === 'waitForElementToBeRemoved') && second !== undefined) {
            sees(node, second);
        }

        if (called !== null && /^find(All)?By[A-Z]/.test(called) && node.arguments[2] !== undefined) {
            sees(node, node.arguments[2]);
        }

        if ((kind === 'vi' && member?.name === 'setConfig') || (ts.isIdentifier(callee) && configures.has(callee.text))) {
            sees(node, first);
        }
    });

    walk(source, (node) => {
        if (!ts.isPropertyAssignment(node) && !ts.isShorthandPropertyAssignment(node)) {
            return;
        }

        const value = ts.isPropertyAssignment(node) ? node.initializer : node.name;

        switch (nameOf(node.name)) {
            case 'timeout':
                atLeast(value, ownOptions.has(node.parent) ? limit + 1 : limit - WAIT_MARGIN);
                break;
            case 'testTimeout':
            case 'hookTimeout':
                atLeast(value, limit);
                break;
            case 'asyncUtilTimeout': {
                /* Testing Library's own wait: long enough for a busy machine, and over before the test's, so it fails with its own message. */
                const wait = numberOf(value);

                if (wait === null || wait < limit - WAIT_MARGIN || wait >= limit) {
                    found.add(lineOf(source, node));
                }

                break;
            }
        }
    });

    return findings(source, found, 'timeout');
}

/** The lines of a file that read a clock, by any name: performance, Date.now, a new Date, and process's CPU and high-resolution times. */
export function clockReadsIn(source: ts.SourceFile): number[] {
    const found = new Set<number>();
    type Clock = 'performance' | 'process' | 'Date';
    /* The names each clock goes by in this file, kept in a Map, as names.performance would read as a clock. */
    const names = new Map<Clock, Set<string>>([
        ['performance', new Set(['performance'])],
        ['process', new Set(['process'])],
        ['Date', new Set(['Date'])],
    ]);
    /** The clock an expression is, as performance, globalThis.performance or an alias of it. */
    const isClock = (name: string | null): name is Clock => name !== null && names.has(name as Clock);
    const clockOf = (node: ts.Expression): Clock | null => {
        const expression = bare(node);

        if (ts.isIdentifier(expression)) {
            return [...names].find(([, known]) => known.has(expression.text))?.[0] ?? null;
        }

        const name = memberOf(expression)?.name ?? null;

        return isClock(name) ? name : null;
    };
    /** Whether reading `member` from the clock reads the time. */
    const reads = (clock: Clock, member: string) => clock === 'performance' || (clock === 'process' && PROCESS_CLOCKS.includes(member)) || (clock === 'Date' && member === 'now');

    walk(source, (node) => {
        if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) {
            return;
        }

        const from = node.moduleSpecifier.text.replace(/^node:/, '');
        const clause = node.importClause;
        const bindings = clause?.namedBindings;

        if (from === 'process') {
            if (clause?.name !== undefined) {
                names.get('process')!.add(clause.name.text);
            }

            if (bindings !== undefined && ts.isNamespaceImport(bindings)) {
                names.get('process')!.add(bindings.name.text);
            } else if (bindings?.elements.some((element) => PROCESS_CLOCKS.includes((element.propertyName ?? element.name).text))) {
                found.add(lineOf(source, node));
            }
        }

        if (from === 'perf_hooks' && bindings !== undefined && !ts.isNamespaceImport(bindings)) {
            for (const element of bindings.elements) {
                if ((element.propertyName ?? element.name).text === 'performance') {
                    names.get('performance')!.add(element.name.text);
                }
            }
        }
    });

    /* A const that holds a clock, as const perf = performance or const { performance: perf } = globalThis, is that clock too. */
    for (let grew = true; grew; ) {
        grew = false;

        walk(source, (node) => {
            if (!ts.isVariableDeclaration(node) || node.initializer === undefined) {
                return;
            }

            const add = (clock: Clock, name: string) => {
                if (!names.get(clock)!.has(name)) {
                    names.get(clock)!.add(name);
                    grew = true;
                }
            };

            if (ts.isIdentifier(node.name)) {
                const clock = clockOf(node.initializer);

                if (clock !== null) {
                    add(clock, node.name.text);
                }
            } else if (ts.isObjectBindingPattern(node.name)) {
                for (const element of node.name.elements) {
                    const clock = nameOf(element.propertyName ?? element.name);

                    if (isClock(clock) && ts.isIdentifier(element.name)) {
                        add(clock, element.name.text);
                    }
                }
            }
        });
    }

    walk(source, (node) => {
        const member = memberOf(node);
        const clock = member === null ? null : clockOf(member.object);

        if (member !== null && clock !== null && reads(clock, member.name)) {
            found.add(lineOf(source, node));
        }

        /* new Date() and Date() read the time; new Date(given) does not. */
        if ((ts.isNewExpression(node) && (node.arguments ?? []).length === 0) || ts.isCallExpression(node)) {
            if (clockOf(node.expression) === 'Date') {
                found.add(lineOf(source, node));
            }
        }

        /* const { now } = performance reads the member as surely as performance.now does. */
        if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer !== undefined) {
            const from = clockOf(node.initializer);

            if (
                from !== null &&
                node.name.elements.some((element) => element.dotDotDotToken !== undefined || reads(from, nameOf(element.propertyName ?? element.name) ?? ''))
            ) {
                found.add(lineOf(source, node));
            }
        }
    });

    return findings(source, found, 'clock');
}
