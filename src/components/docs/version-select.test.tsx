import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { DocsRouterProvider } from './docs-router';
import { VersionSelect } from './version-select';
import type { DocsVersion } from './version-select';

const versions: DocsVersion[] = [
    { id: '1.x', label: '1.x', latest: true, url: '/docs/1.x/gates' },
    { id: '0.x', label: '0.x', latest: false, url: '/docs/0.x/gates' },
    { id: '0.1', label: '0.1', latest: false, url: null },
];

/** Draws the select on version 0.x, with a router whose navigate is the returned mock. */
function draw() {
    const navigate = vi.fn();

    render(
        <DocsRouterProvider navigate={navigate}>
            <VersionSelect version="0.x" versions={versions} />
        </DocsRouterProvider>,
    );

    return { navigate, user: userEvent.setup() };
}

describe('VersionSelect', () => {
    it('shows the version being read', () => {
        draw();

        expect(screen.getByRole('combobox', { name: 'Docs version' })).toHaveTextContent('Version 0.x');
    });

    it('lists each version, and marks the latest', async () => {
        const { user } = draw();

        await user.click(screen.getByRole('combobox', { name: 'Docs version' }));

        expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
            'Version 1.xlatest',
            'Version 0.x',
            'Version 0.1',
        ]);
    });

    it("goes to a version's URL through the router when the reader picks it", async () => {
        const { navigate, user } = draw();

        await user.click(screen.getByRole('combobox', { name: 'Docs version' }));
        await user.click(screen.getByRole('option', { name: /Version 1\.x/ }));

        expect(navigate.mock.calls).toEqual([['/docs/1.x/gates']]);
    });

    it('stays on the page for a version with nowhere to go', async () => {
        const { navigate, user } = draw();

        await user.click(screen.getByRole('combobox', { name: 'Docs version' }));
        await user.click(screen.getByRole('option', { name: 'Version 0.1' }));

        expect(navigate).not.toHaveBeenCalled();
    });
});
