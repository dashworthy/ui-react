import { act, render as draw } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import { CirclePlay, ShieldCheck } from 'lucide-react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetStored } from '../../lib/docs/stored';
import { DocsRouterProvider } from './docs-router';
import type { DocsLinkProps } from './docs-router';
import { DocsSidebar, sidebarKey } from './docs-sidebar';
import type { DocsNavGroup, DocsPageIcon } from './docs-sidebar';

/** Groups of pages, with `current` the page being read. */
function nav(groups: Record<string, string[]>, current: string): DocsNavGroup[] {
    return Object.entries(groups).map(([title, pages]) => ({
        title,
        current: pages.includes(current),
        items: pages.map((page) => ({
            slug: page.toLowerCase().replaceAll(' ', '-'),
            title: page,
            url: `/docs/0.x/${page.toLowerCase().replaceAll(' ', '-')}`,
            current: page === current,
            new: false,
        })),
    }));
}

const groups = {
    'Get started': ['Getting started', 'Coding agents'],
    'Write a flow': ['Flows and stages', 'Workers', 'Routes', 'Gates'],
    'Run work': ['Runs', 'Batches'],
    Reference: ['Commands', 'Configuration'],
};

const KEY = sidebarKey('0.x');

let screen: RenderResult | null = null;
let host: HTMLElement;

/** Draws the sidebar, or draws it again on another page as a page visit does. */
function render(
    current = 'Gates',
    navigation = nav(groups, current),
    icons?: Record<string, DocsPageIcon>,
) {
    const sidebar = <DocsSidebar navigation={navigation} version="0.x" icons={icons} />;

    if (screen) {
        screen.rerender(sidebar);
    } else {
        screen = draw(sidebar);
        host = screen.container;
    }
}

beforeEach(() => {
    localStorage.clear();
    resetStored();
});

afterEach(() => {
    screen?.unmount();
    screen = null;
    resetStored();
    localStorage.clear();
});

const heading = (title: string) =>
    [...host.querySelectorAll<HTMLButtonElement>('h2 > button')].find(
        (button) => button.textContent === title,
    )!;

/** The titles of the groups that show open. */
const open = () =>
    [...host.querySelectorAll<HTMLButtonElement>('h2 > button')]
        .filter((button) => button.getAttribute('aria-expanded') === 'true')
        .map((button) => button.textContent);

/** The pages a reader can see: those in lists that are not hidden. */
const visible = () =>
    [...host.querySelectorAll('ul:not([hidden]) a')].map((link) => link.textContent);

const ALL = ['Get started', 'Write a flow', 'Run work', 'Reference'];

describe('DocsSidebar', () => {
    it('opens every group on load, and marks the page', () => {
        render('Gates');

        expect(open()).toEqual(ALL);
        expect(visible()).toHaveLength(10);
        expect(host.querySelector('[aria-current="page"]')?.textContent).toBe('Gates');
    });

    it('ties each heading button to its list, which stays in the page while closed', () => {
        render('Gates');

        const button = heading('Run work');
        const list = () => document.getElementById(button.getAttribute('aria-controls')!)!;

        expect(button.closest('h2')).not.toBeNull();
        expect(button.type).toBe('button');
        expect(list().tagName).toBe('UL');
        expect(list().hidden).toBe(false);
        expect(list().textContent).toBe('RunsBatches');

        act(() => button.click());

        expect(list().hidden).toBe(true);
        expect(list().textContent).toBe('RunsBatches');
    });

    it('closes and opens a group on click, leaving the others as they are', () => {
        render('Gates');

        act(() => heading('Run work').click());
        expect(open()).toEqual(['Get started', 'Write a flow', 'Reference']);

        act(() => heading('Reference').click());
        expect(open()).toEqual(['Get started', 'Write a flow']);

        act(() => heading('Run work').click());
        expect(open()).toEqual(['Get started', 'Write a flow', 'Run work']);

        act(() => heading('Write a flow').click());
        expect(open()).toEqual(['Get started', 'Run work']);
    });

    it('remembers closed groups for the version, on the next page too', () => {
        render('Gates');
        act(() => heading('Reference').click());
        act(() => heading('Write a flow').click());

        expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({
            Reference: false,
            'Write a flow': false,
        });

        // A page in Reference: its group opens though it was closed, and
        // Write a flow stays closed.
        render('Commands');
        expect(open()).toEqual(['Get started', 'Run work', 'Reference']);

        // On a page in Run work, both closed groups stay closed.
        render('Runs');
        expect(open()).toEqual(['Get started', 'Run work']);

        // Back on Gates, the current group opens though it was closed.
        render('Gates');
        expect(open()).toEqual(['Get started', 'Write a flow', 'Run work']);
    });

    it('reads the choices kept from an earlier visit', () => {
        localStorage.setItem(
            KEY,
            JSON.stringify({ 'Get started': false, 'Write a flow': false, Reference: true }),
        );

        render('Gates');

        expect(open()).toEqual(['Write a flow', 'Run work', 'Reference']);
    });

    it('keeps choices apart by version, under a docs- key', () => {
        expect(KEY).toBe('docs-sidebar:0.x');

        localStorage.setItem(sidebarKey('1.x'), JSON.stringify({ Reference: false }));

        render('Gates');

        expect(open()).toEqual(ALL);
    });

    it('ignores kept choices it cannot read', () => {
        localStorage.setItem(KEY, '{not json');

        render('Gates');

        expect(open()).toEqual(ALL);
    });

    it('renders on the server with every group open, whatever is kept', () => {
        localStorage.setItem(KEY, JSON.stringify({ Reference: false }));

        const html = renderToString(<DocsSidebar navigation={nav(groups, 'Gates')} version="0.x" />);

        expect(html.match(/aria-expanded="true"/g)).toHaveLength(4);
        expect(html).not.toContain('aria-expanded="false"');
        // Every page is linked, for crawlers and readers without JavaScript.
        expect(html.match(/<a /g)).toHaveLength(10);
        expect(html).not.toMatch(/<ul[^>]* hidden=""/);
    });

    it('applies kept closed groups after the server render', () => {
        localStorage.setItem(KEY, JSON.stringify({ Reference: false }));

        render('Gates');

        expect(open()).toEqual(['Get started', 'Write a flow', 'Run work']);
        expect(visible()).not.toContain('Commands');
    });

    it('shows each group’s page count beside its heading, outside its button', () => {
        render('Gates');

        const count = (title: string) =>
            heading(title).parentElement!.querySelector(':scope > span')?.textContent;

        expect(count('Write a flow')).toBe('4');
        expect(count('Run work')).toBe('2');

        // A closed group keeps its count, which says what it holds.
        act(() => heading('Run work').click());
        expect(count('Run work')).toBe('2');
    });

    it('marks a new page beside its link, and the link’s text stays its title', () => {
        const navigation = nav(groups, 'Gates');
        navigation[2]!.items[1]!.new = true;

        render('Gates', navigation);

        const marked = [...host.querySelectorAll('li')]
            .filter((item) => item.textContent?.endsWith('New'))
            .map((item) => item.querySelector('a')!.textContent);

        expect(marked).toEqual(['Batches']);
    });

    it('shows each page’s icon from icons, and a plain one for a page without its own', () => {
        const icon = (title: string) =>
            [...host.querySelectorAll('a')]
                .find((link) => link.textContent === title)!
                .querySelector('svg');

        render('Gates', nav({ ...groups, More: ['A page without one'] }, 'Gates'), {
            runs: CirclePlay,
            gates: ShieldCheck,
        });

        expect(icon('Runs')?.classList).toContain('lucide-circle-play');
        expect(icon('A page without one')?.classList).toContain('lucide-file');
        // The current page's icon is in the accent colour, as its rule and text are.
        expect(icon('Gates')?.classList).toContain('lucide-shield-check');
        expect(icon('Gates')?.classList).toContain('text-docs-accent');
        expect(icon('Workers')?.classList).toContain('text-slate-400');
    });

    it('shows a plain page for every page without icons', () => {
        render('Gates');

        expect(
            [...host.querySelectorAll('a svg')].every((svg) => svg.classList.contains('lucide-file')),
        ).toBe(true);
    });

    it("links through the host's router, and calls onNavigate on a click", () => {
        const onNavigate = vi.fn();
        const Link = ({ href, children, ...props }: DocsLinkProps) => (
            <a {...props} href={href} data-router="host">
                {children}
            </a>
        );

        screen = draw(
            <DocsRouterProvider Link={Link}>
                <DocsSidebar navigation={nav(groups, 'Gates')} version="0.x" onNavigate={onNavigate} />
            </DocsRouterProvider>,
        );
        host = screen.container;

        const runs = [...host.querySelectorAll('a')].find((link) => link.textContent === 'Runs')!;

        expect(runs).toHaveAttribute('data-router', 'host');
        expect(runs).toHaveAttribute('href', '/docs/0.x/runs');

        runs.addEventListener('click', (event) => event.preventDefault());
        act(() => runs.click());

        expect(onNavigate).toHaveBeenCalledOnce();
    });

    it('keeps 50 pages short once the reader closes groups, and keeps them closed', () => {
        const many = Object.fromEntries(
            Array.from({ length: 10 }, (_, g) => [
                `Group ${g + 1}`,
                Array.from({ length: 5 }, (_, p) => `Page ${g * 5 + p + 1}`),
            ]),
        );
        const others = Object.keys(many).filter((title) => title !== 'Group 5');

        render('Page 23', nav(many, 'Page 23'));

        expect(host.querySelectorAll('h2 > button')).toHaveLength(10);
        expect(visible()).toHaveLength(50);

        for (const title of others) {
            act(() => heading(title).click());
        }

        expect(open()).toEqual(['Group 5']);
        expect(host.querySelectorAll('a')).toHaveLength(50);
        expect(host.querySelectorAll('ul[hidden]')).toHaveLength(9);
        expect(visible()).toEqual(['Page 21', 'Page 22', 'Page 23', 'Page 24', 'Page 25']);

        // On another page, the closed groups stay closed and its own group opens.
        render('Page 42', nav(many, 'Page 42'));
        expect(open()).toEqual(['Group 5', 'Group 9']);
        expect(host.querySelectorAll('ul[hidden]')).toHaveLength(8);
    });
});
