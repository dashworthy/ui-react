/// <reference types="vite/client" />

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { composeStories, composeStory } from '@storybook/react-vite';
import type { Meta, StoryFn } from '@storybook/react-vite';
import { builtinHandlers, builtinResolvers, ERROR_CODES, makeFsImporter, parse } from 'react-docgen';
import type { Documentation } from 'react-docgen';
import { afterEach, describe, expect, it, vi } from 'vitest';

type StoryModule = Record<string, StoryFn> & { default: Meta };
type Documented = { __docgenInfo?: unknown };

// Every stories module Storybook loads: .storybook/main.ts takes ../src/**/*.stories.@(ts|tsx).
const stories = import.meta.glob<StoryModule>('./**/*.stories.{ts,tsx}', { eager: true });
// Every module Storybook's plugin would parse: each .ts and .tsx file but tests, type tests and stories.
const sources = import.meta.glob<Record<string, unknown>>(
    ['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}', '!./**/*.test-d.ts', '!./**/*.d.ts', '!./**/*.stories.{ts,tsx}'],
    { eager: true },
);

/**
 * The props tables of a file's exported components, as Storybook's
 * react-docgen plugin builds them and attaches them to each component as
 * `__docgenInfo`. Storybook builds a story's argTypes from that table. Vitest
 * has no such plugin, so the stories test never builds them.
 *
 * The parse options mirror `reactDocgen()` in @storybook/react-vite 10.6.3,
 * `src/plugins/react-docgen.ts` (built as
 * `dist/_node-chunks/react-docgen-HQP37UEY.js`): the
 * FindExportedDefinitionsResolver, the built-in handlers, a file system
 * importer, and no table for a file with no component. Two parts are left
 * out. Its actualNameHandler names the variable a table is attached to; here
 * a table goes to the export of its displayName, and a table that names no
 * export fails the test, so no component goes unchecked. Its importer also
 * follows tsconfig paths; src imports its own files by relative path.
 */
function docgenOf(path: string): Documentation[] {
    const filename = resolve(__dirname, path);

    try {
        return parse(readFileSync(filename, 'utf8'), {
            filename,
            resolver: new builtinResolvers.FindExportedDefinitionsResolver(),
            handlers: Object.values(builtinHandlers),
            importer: makeFsImporter(),
        });
    } catch (error) {
        if ((error as { code?: unknown }).code === ERROR_CODES.MISSING_DEFINITION) {
            return [];
        }

        throw error;
    }
}

const tables = Object.entries(sources).flatMap(([path, module]) =>
    docgenOf(path).map((documentation) => ({
        path,
        name: documentation.displayName ?? '(no displayName)',
        component: documentation.displayName ? module[documentation.displayName] : undefined,
        documentation,
    })),
);

/** Each exported component under src, with its props table. */
const documented = tables.filter((table) => table.component !== undefined);
const tableOf = new Map<unknown, Documentation>(documented.map(({ component, documentation }) => [component, documentation]));

const restores: Array<() => void> = [];

/** Gives a component its props table, as Storybook does, until the test ends. */
function attachDocgen(component: unknown): void {
    const target = component as Documented;
    const had = Object.prototype.hasOwnProperty.call(target, '__docgenInfo');
    const previous = target.__docgenInfo;

    target.__docgenInfo = tableOf.get(component);
    restores.push(() => {
        if (had) {
            target.__docgenInfo = previous;
        } else {
            delete target.__docgenInfo;
        }
    });
}

afterEach(() => {
    restores.splice(0).reverse().forEach((restore) => restore());
    vi.restoreAllMocks();
});

it('finds the export of every props table', () => {
    const unmatched = tables.filter((table) => table.component === undefined).map(({ path, name }) => `${name} (${path})`);

    expect(tables.length).toBeGreaterThan(0);
    expect(unmatched).toEqual([]);
});

it('parses with the react-docgen Storybook runs', () => {
    const fromHere = createRequire(import.meta.url);
    const fromStorybook = createRequire(fromHere.resolve('@storybook/react-vite/package.json'));

    expect(fromHere.resolve('react-docgen')).toBe(fromStorybook.resolve('react-docgen'));
});

describe.each(documented.map((entry) => [`${entry.name} (${entry.path})`, entry] as const))(
    '%s',
    (_label, { component, documentation }) => {
        it('gives every typed prop an argType with a type, and logs no error', () => {
            const error = vi.spyOn(console, 'error').mockImplementation(() => {});

            attachDocgen(component);

            const { argTypes } = composeStory({}, { title: 'Docgen', component } as Meta);
            // A prop known only by its default value has no type to give; Storybook shows it untyped.
            const untyped = Object.entries(documentation.props ?? {})
                .filter(([prop, descriptor]) => descriptor.tsType && !argTypes[prop]?.type?.name)
                .map(([prop]) => prop);

            expect(error).not.toHaveBeenCalled();
            expect(untyped).toEqual([]);
        });
    },
);

describe.each(Object.entries(stories))('%s', (_path, module) => {
    it("builds every story's argTypes from its component's props table without an error", () => {
        const { component, subcomponents = {} } = module.default;
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});

        if (component) {
            expect(tableOf.has(component), 'the component has a props table').toBe(true);
        }

        [component, ...Object.values(subcomponents)].filter(Boolean).forEach(attachDocgen);

        expect(Object.keys(composeStories(module)).length).toBeGreaterThan(0);
        expect(error).not.toHaveBeenCalled();
    });
});
