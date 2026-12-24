import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 | TanStack's table is one object for the table's life, whose methods answer
 | its current state. Code the React Compiler memoizes keeps what those methods
 | answered while the object stays the same, so a header's arrow and the rows
 | would stop following the props. GridTable calls useReactTable, which the
 | compiler knows it must not memoize, and GridTableBody, which reads the table
 | it is handed, opts out with 'use no memo'. This compiles both files as
 | Storybook's Vite plugin does (.storybook/vite.config.ts), and as an app that
 | builds the package's source with the compiler would.
 */

/** What this reads of Babel's API. */
type Babel = {
    transformSync: (code: string, options: object) => { code?: string | null } | null;
};

const fromHere = createRequire(import.meta.url);
// The Babel that @vitejs/plugin-react runs the compiler in.
const babel = createRequire(fromHere.resolve('@vitejs/plugin-react'))('@babel/core') as Babel;

/** The file as the React Compiler leaves it. */
function compiled(file: string): string {
    const filename = resolve(__dirname, file);
    const output = babel.transformSync(readFileSync(filename, 'utf8'), {
        filename,
        babelrc: false,
        configFile: false,
        parserOpts: { plugins: ['jsx', 'typescript'] },
        plugins: [fromHere.resolve('babel-plugin-react-compiler')],
    });

    return output?.code ?? '';
}

/** One exported function of compiled code: from its line to the next top-level function. */
function functionIn(code: string, name: string): string {
    // Babel keeps the TypeScript, so a generic function's name is followed by its type parameters.
    const start = code.search(new RegExp(`export function ${name}[<(]`));

    expect(start, `${name} is in the compiled code`).toBeGreaterThan(-1);

    const next = code.slice(start + 1).search(/\n(export )?function /);

    return next === -1 ? code.slice(start) : code.slice(start, start + 1 + next);
}

describe('the React Compiler', () => {
    it('memoizes other components of these files, so the check can see memoized code', () => {
        expect(compiled('grid-table.tsx')).toContain('react/compiler-runtime');
    });

    it.each([
        ['GridTable', 'grid-table.tsx'],
        ['GridTableBody', 'grid-table-body.tsx'],
    ])('leaves %s unmemoized, so what it reads from the table follows every render', (name, file) => {
        expect(functionIn(compiled(file), name)).not.toMatch(/\b_c\(/);
    });
});
