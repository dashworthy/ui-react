import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { DocsRouterProvider } from './docs-router';
import { DocsSearch } from './docs-search';
import type { DocsSearchPage } from './docs-search';

const pages: DocsSearchPage[] = [
    {
        title: 'Gates',
        group: 'Write a flow',
        url: '/docs/0.x/gates',
        headings: [
            { title: 'Add a gate to a stage', url: '/docs/0.x/gates#add-a-gate-to-a-stage' },
            { title: 'Answer a gate in your own terminal', url: '/docs/0.x/gates#answer-a-gate-in-your-own-terminal' },
        ],
    },
    {
        title: 'Runs',
        group: 'Run work',
        url: '/docs/0.x/runs',
        headings: [
            { title: 'Start a run', url: '/docs/0.x/runs#start-a-run' },
            { title: 'Change a flow during a run', url: '/docs/0.x/runs#change-a-flow-during-a-run' },
        ],
    },
    {
        title: 'Flows and stages',
        group: 'Write a flow',
        url: '/docs/0.x/flows-and-stages',
        headings: [
            {
                title: 'Errors fail the check, warnings do not',
                url: '/docs/0.x/flows-and-stages#errors-fail-the-check-warnings-do-not',
            },
            { title: 'Check a flow', url: '/docs/0.x/flows-and-stages#check-a-flow' },
        ],
    },
    {
        title: 'Configuration',
        group: 'Reference',
        url: '/docs/0.x/configuration',
        headings: [{ title: 'Settings and their defaults', url: '/docs/0.x/configuration#settings-and-their-defaults' }],
    },
];

/**
 * Draws the search with a router whose navigate is the returned mock, and
 * opens it. `search` puts a query in the box in one go, as a paste does.
 */
async function openSearch() {
    const navigate = vi.fn();
    const user = userEvent.setup();

    render(
        <DocsRouterProvider navigate={navigate}>
            <DocsSearch pages={pages} version="0.x" />
        </DocsRouterProvider>,
    );

    await user.click(screen.getByRole('button', { name: /Search docs/ }));

    const input = screen.getByPlaceholderText('Search the 0.x docs…');
    const search = async (query: string) => {
        await user.clear(input);
        await user.paste(query);
    };

    return { navigate, user, search };
}

/** The titles of the results shown, in their order. */
const results = () =>
    within(screen.getByRole('dialog'))
        .queryAllByRole('option')
        .map((option) => option.querySelector('span')?.textContent);

describe('DocsSearch', () => {
    it('opens from its button, with every page and heading', async () => {
        await openSearch();

        expect(screen.getByRole('dialog', { name: 'Search the docs' })).toBeInTheDocument();
        expect(screen.getByText('Search page titles and headings in version 0.x')).toBeInTheDocument();
        expect(results()).toHaveLength(11);
    });

    it('opens and closes on ⌘K and Ctrl+K, unless it does not listen', () => {
        const { rerender } = render(<DocsSearch pages={pages} version="0.x" />);

        act(() => {
            fireEvent.keyDown(window, { key: 'k', metaKey: true });
        });
        expect(screen.getByRole('dialog')).toBeInTheDocument();

        act(() => {
            fireEvent.keyDown(window, { key: 'K', ctrlKey: true });
        });
        expect(screen.queryByRole('dialog')).toBeNull();

        rerender(<DocsSearch pages={pages} version="0.x" listen={false} />);
        act(() => {
            fireEvent.keyDown(window, { key: 'k', metaKey: true });
        });
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('finds the pages and headings with every word typed, in any order', async () => {
        const { search } = await openSearch();

        await search('gate');
        expect(results()).toEqual(['Gates', 'Add a gate to a stage', 'Answer a gate in your own terminal']);

        await search('run flow');
        expect(results()).toEqual(['Change a flow during a run']);
    });

    it("finds a page by its group, but not the page's headings", async () => {
        const { search } = await openSearch();

        await search('reference');

        expect(results()).toEqual(['Configuration']);
    });

    it('ranks the titles that start with what is typed first', async () => {
        const { search } = await openSearch();

        await search('check');

        expect(results()).toEqual(['Check a flow', 'Errors fail the check, warnings do not']);
    });

    it('says when nothing matches', async () => {
        const { search } = await openSearch();

        await search('webhook');

        expect(results()).toEqual([]);
        expect(screen.getByText('No pages or headings match.')).toBeInTheDocument();
    });

    it("goes to a heading's URL through the router, and closes", async () => {
        const { navigate, user, search } = await openSearch();

        await search('start a run');
        await user.click(screen.getByRole('option', { name: 'Start a run' }));

        expect(navigate.mock.calls).toEqual([['/docs/0.x/runs#start-a-run']]);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it("goes to the first result's page on Enter", async () => {
        const { navigate, user, search } = await openSearch();

        await search('configuration');
        await user.keyboard('{Enter}');

        expect(navigate.mock.calls).toEqual([['/docs/0.x/configuration']]);
    });
});
