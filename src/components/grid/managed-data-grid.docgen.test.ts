import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { composeStories } from '@storybook/react-vite';
import { builtinHandlers, builtinResolvers, makeFsImporter, parse } from 'react-docgen';
import { afterEach, expect, it, vi } from 'vitest';

import { ManagedDataGrid } from './managed-data-grid';
import * as stories from './managed-data-grid.stories';

/**
 * The props table Storybook's react-docgen plugin attaches to the component
 * in Storybook. Vitest has no such plugin, so a story renders here without
 * one and never builds its argTypes from it.
 */
function docgenOf(file: string, displayName: string) {
    const filename = resolve(__dirname, file);
    const found = parse(readFileSync(filename, 'utf8'), {
        filename,
        resolver: new builtinResolvers.FindExportedDefinitionsResolver(),
        handlers: Object.values(builtinHandlers),
        importer: makeFsImporter(),
    }).find((documentation) => documentation.displayName === displayName);

    if (!found) {
        throw new Error(`react-docgen found no ${displayName} in ${file}`);
    }

    return found;
}

afterEach(() => {
    vi.restoreAllMocks();
});

it("builds every story's argTypes from the component's props table without an error", () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    Object.assign(ManagedDataGrid, {
        __docgenInfo: docgenOf('managed-data-grid.tsx', 'ManagedDataGrid'),
    });

    const composed = Object.values(composeStories(stories));

    expect(composed.length).toBeGreaterThan(0);
    expect(error).not.toHaveBeenCalled();

    for (const story of composed) {
        expect(story.argTypes.baseFilterSets?.type).toMatchObject({ name: 'array' });
    }
});
