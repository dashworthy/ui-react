import { act, render as draw } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import { CirclePlay, ShieldCheck } from 'lucide-react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetStored } from '../../lib/docs/stored';
import { FOCUS } from '../../lib/docs/tokens';
import { below, docsColor, focusRingFaults } from '../../test-contrast';
import type { ContrastPair } from '../../test-contrast';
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

    it('applies kept closed groups once it hydrates the server render, without a mismatch', async () => {
        localStorage.setItem(KEY, JSON.stringify({ Reference: false }));

        const sidebar = <DocsSidebar navigation={nav(groups, 'Gates')} version="0.x" />;
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
        const recoverable = vi.fn();

        host = document.createElement('div');
        host.innerHTML = renderToString(sidebar);
        document.body.append(host);

        expect(open()).toEqual(ALL);

        try {
            const root = await act(async () => hydrateRoot(host, sidebar, { onRecoverableError: recoverable }));

            expect(open()).toEqual(['Get started', 'Write a flow', 'Run work']);
            expect(visible()).not.toContain('Commands');
            expect(recoverable).not.toHaveBeenCalled();
            expect(errors).not.toHaveBeenCalled();

            act(() => root.unmount());
        } finally {
            errors.mockRestore();
            host.remove();
        }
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
        expect(icon('Workers')?.classList).toContain('text-slate-500');
    });

    it('shows a plain page for a slug every object has, such as constructor, and opens a group named like one', () => {
        const page = (slug: string, current = false) => ({ slug, title: `Page ${slug}`, url: `/docs/0.x/${slug}`, current });
        const navigation: DocsNavGroup[] = [
            { title: 'constructor', current: false, items: ['constructor', 'toString', '__proto__', 'hasOwnProperty'].map((slug) => page(slug)) },
            { title: 'toString', current: true, items: [page('gates', true)] },
            { title: '__proto__', current: false, items: [page('runs')] },
        ];

        render('Gates', navigation, { runs: CirclePlay });

        const icons = () =>
            Object.fromEntries([...host.querySelectorAll('a')].map((link) => [link.textContent, link.querySelector('svg')?.getAttribute('class')]));

        expect(icons()).toEqual({
            'Page constructor': expect.stringContaining('lucide-file'),
            'Page toString': expect.stringContaining('lucide-file'),
            'Page __proto__': expect.stringContaining('lucide-file'),
            'Page hasOwnProperty': expect.stringContaining('lucide-file'),
            'Page gates': expect.stringContaining('lucide-file'),
            'Page runs': expect.stringContaining('lucide-circle-play'),
        });
        expect(open()).toEqual(['constructor', 'toString', '__proto__']);
        expect(host.querySelectorAll('h2 > button[aria-expanded]')).toHaveLength(3);

        act(() => heading('constructor').click());
        act(() => heading('__proto__').click());

        expect(open()).toEqual(['toString']);
        // Kept as the groups' own keys; an object literal's __proto__ would set its prototype instead.
        expect(localStorage.getItem(KEY)).toBe('{"constructor":false,"__proto__":false}');
    });

    it('closes the current group in every copy of the sidebar, and opens it again on the next page', () => {
        const both = (current: string) => (
            <>
                <DocsSidebar navigation={nav(groups, current)} version="0.x" />
                <DocsSidebar navigation={nav(groups, current)} version="0.x" />
            </>
        );

        screen = draw(both('Gates'));
        host = screen.container;

        const [desktop, mobile] = [...host.querySelectorAll('nav')];
        const openIn = (copy: Element) =>
            [...copy.querySelectorAll('h2 > button')]
                .filter((button) => button.getAttribute('aria-expanded') === 'true')
                .map((button) => button.textContent);
        const writeAFlow = [...mobile!.querySelectorAll<HTMLButtonElement>('h2 > button')].find((button) => button.textContent === 'Write a flow')!;

        act(() => writeAFlow.click());

        expect(openIn(mobile!)).toEqual(['Get started', 'Run work', 'Reference']);
        expect(openIn(desktop!)).toEqual(['Get started', 'Run work', 'Reference']);

        screen.rerender(both('Workers'));

        expect(openIn(desktop!)).toEqual(ALL);
        expect(openIn(mobile!)).toEqual(ALL);

        screen.rerender(both('Gates'));

        expect(openIn(desktop!)).toEqual(ALL);
    });

    it('keeps each site on one origin apart, under its own key', () => {
        localStorage.setItem(sidebarKey('0.x', 'loom'), JSON.stringify({ Reference: false }));

        screen = draw(<DocsSidebar navigation={nav(groups, 'Gates')} version="0.x" site="weft" />);
        host = screen.container;
        expect(open()).toEqual(ALL);

        screen.rerender(<DocsSidebar navigation={nav(groups, 'Gates')} version="0.x" site="loom" />);
        expect(open()).toEqual(['Get started', 'Write a flow', 'Run work']);
    });

    it('keeps the article styles off the sidebar', () => {
        render('Gates');

        expect(host.querySelector('nav')).toHaveClass('not-prose');
    });

    it('keeps text at 4.5:1, and icons and marks at 3:1, on the page, the surface and white', () => {
        const navigation = nav(groups, 'Gates');

        navigation[2]!.items[1]!.new = true;
        render('Gates', navigation, { runs: CirclePlay, gates: ShieldCheck });
        act(() => heading('Run work').click());

        const sidebar = host.querySelector('nav')!;
        const svgColour = (svg: Element) => docsColor(svg.getAttribute('class')!, 'text');
        const triggers = [...sidebar.querySelectorAll<HTMLElement>('h2 > button')];
        const links = [...sidebar.querySelectorAll<HTMLElement>('a')];
        const current = links.find((link) => link.getAttribute('aria-current') === 'page')!;
        const badge = [...sidebar.querySelectorAll<HTMLElement>('li > span')].find((span) => span.textContent === 'New')!;

        expect(triggers.some((trigger) => trigger.dataset.state === 'open')).toBe(true);
        expect(
            below(4.5, [
                ...triggers.map((trigger): ContrastPair => [
                    `group "${trigger.textContent}"`,
                    trigger.dataset.state === 'open' ? docsColor(trigger.className, 'data-[state=open]:text') : docsColor(trigger.className, 'text'),
                ]),
                ...[...sidebar.querySelectorAll<HTMLElement>('h2 > span')].map((count): ContrastPair => [`count ${count.textContent}`, docsColor(count.className, 'text')]),
                ...links.map((link): ContrastPair => [`link "${link.textContent}"`, docsColor(link.className, 'text')]),
                ['new badge', docsColor(badge.className, 'text')],
            ]),
        ).toEqual([]);
        expect(
            below(3, [
                ...[...sidebar.querySelectorAll('svg')].map((svg): ContrastPair => [`icon ${[...svg.classList].find((name) => name.startsWith('lucide-'))}`, svgColour(svg)]),
                ['current page edge', docsColor(current.className, 'border')],
                ['new marker', docsColor(badge.querySelector('span')!.className, 'bg')],
            ]),
        ).toEqual([]);
    });

    it("draws the docs focus, FOCUS.ring, inside each control's edge, as a sidebar that scrolls clips what is outside it", () => {
        render('Gates');

        const sidebar = host.querySelector('nav')!;
        const controls = sidebar.querySelectorAll('a, button');
        const inset = FOCUS.ring.replace('focus-visible:outline-offset-2', 'focus-visible:-outline-offset-2').split(' ');

        expect(controls.length).toBeGreaterThan(0);
        // FOCUS.ring's every check but its offset, which is inside the edge here.
        expect(focusRingFaults(sidebar).filter((fault) => !fault.endsWith(': no focus-visible:outline-offset-2'))).toEqual([]);

        for (const control of controls) {
            expect(inset.filter((token) => !control.classList.contains(token)), control.textContent!).toEqual([]);
            expect(control, control.textContent!).not.toHaveClass('focus-visible:outline-offset-2');
        }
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
