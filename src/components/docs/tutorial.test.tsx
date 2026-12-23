import { resolve } from 'node:path';
import { composeStories } from '@storybook/react-vite';
import { compile, optimize } from '@tailwindcss/node';
import { act, render, screen, within } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetStored } from '../../lib/docs/stored';
import { below, docsColor, focusRingFaults } from '../../test-contrast';
import type { ContrastPair } from '../../test-contrast';
import {
    PageFooter,
    progressKey,
    ProgressBar,
    StepHeading,
    TutorialIntro,
    TutorialProvider,
    useProgress,
} from './tutorial';
import * as stories from './tutorial.stories';

const KEY = progressKey('0.x', 'getting-started');

const STEPS = ['1-write-the-flow', '2-write-the-workers'];

/** A tutorial page's steps and its bar of steps done, as a docs page puts them together. */
function Tutorial() {
    const [done] = useProgress(KEY);
    // Only this page's steps: what is kept can hold the id of a step since renamed.
    const finished = STEPS.filter((id) => done.includes(id)).length;

    return (
        <TutorialProvider storageKey={KEY}>
            <StepHeading id="1-write-the-flow" number={1} total={2}>
                Write the flow
            </StepHeading>
            <StepHeading id="2-write-the-workers" number={2} total={2}>
                Write the workers
            </StepHeading>
            <ProgressBar done={finished} total={STEPS.length} />
        </TutorialProvider>
    );
}

beforeEach(() => {
    window.localStorage.clear();
    resetStored();
});

afterEach(() => {
    resetStored();
    window.localStorage.clear();
});

/** The steps' "Mark as done" buttons. */
const marks = () => screen.queryAllByRole('button');

describe('the tutorial frame', () => {
    it('heads each step with its place, keeping the heading id', () => {
        const { container } = render(<Tutorial />);

        expect(container.querySelector('h2[id="1-write-the-flow"]')?.textContent).toBe('Write the flow');
        expect(container).toHaveTextContent('Step 1 of 2');
        expect(container).toHaveTextContent('Step 2 of 2');
    });

    it('draws a step heading from React content', () => {
        render(
            <StepHeading id="3-check-the-flow" number={3} total={5}>
                Check the flow with <code>loom validate</code>
            </StepHeading>,
        );

        const heading = screen.getByRole('heading', { level: 2 });

        expect(heading).toHaveAttribute('id', '3-check-the-flow');
        expect(heading.querySelector('code')).toHaveTextContent('loom validate');
    });

    it('marks a step done, keeps it, and the bar follows', () => {
        render(<Tutorial />);

        expect(screen.getByText('0 of 2 steps done')).toBeInTheDocument();

        act(() => marks()[0]!.click());

        expect(marks()[0]).toHaveAttribute('aria-pressed', 'true');
        expect(marks()[0]).toHaveTextContent('Done');
        expect(JSON.parse(window.localStorage.getItem(KEY)!)).toEqual(['1-write-the-flow']);
        expect(screen.getByText('1 of 2 steps done')).toBeInTheDocument();
        expect(screen.getByRole('progressbar', { name: 'Steps done' })).toHaveAttribute(
            'aria-valuenow',
            '1',
        );

        act(() => marks()[0]!.click());

        expect(marks()[0]).toHaveAttribute('aria-pressed', 'false');
        expect(marks()[0]).toHaveTextContent('Mark as done');
        expect(JSON.parse(window.localStorage.getItem(KEY)!)).toEqual([]);
    });

    it('names each button by its step, the same before and after the reader marks it', () => {
        render(<Tutorial />);

        expect(marks().map((button) => button.getAttribute('aria-label') ?? button.textContent)).toEqual([
            'Mark as done, step 1',
            'Mark as done, step 2',
        ]);

        act(() => marks()[0]!.click());

        expect(screen.getByRole('button', { name: 'Mark as done, step 1' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: 'Mark as done, step 2' })).toHaveAttribute('aria-pressed', 'false');
    });

    it('reads the steps done on an earlier visit', () => {
        window.localStorage.setItem(KEY, JSON.stringify(['2-write-the-workers']));

        render(<Tutorial />);

        expect(marks().map((button) => button.getAttribute('aria-pressed'))).toEqual([
            'false',
            'true',
        ]);
        expect(screen.getByText('1 of 2 steps done')).toBeInTheDocument();
    });

    it('shows no button outside a tutorial', () => {
        render(
            <StepHeading id="a" number={1} total={1}>
                A
            </StepHeading>,
        );

        expect(marks()).toHaveLength(0);
        expect(screen.getByText('Step 1 of 1')).toBeInTheDocument();
    });
});

describe('ProgressBar', () => {
    it('fills the share of steps done, and never past the end', () => {
        const { rerender } = render(<ProgressBar done={2} total={5} />);
        const fill = () => screen.getByRole('progressbar').firstElementChild as HTMLElement;

        expect(fill().style.width).toBe('40%');
        expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '5');

        rerender(<ProgressBar done={7} total={5} />);
        expect(fill().style.width).toBe('100%');

        rerender(<ProgressBar done={0} total={0} />);
        expect(fill().style.width).toBe('0%');
    });

    it('never says more steps are done than there are', () => {
        render(<ProgressBar done={7} total={5} />);

        expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '5');
        expect(screen.getByText('5 of 5 steps done')).toBeInTheDocument();
    });
});

describe('TutorialIntro', () => {
    it('lists what the reader needs and what they make, as React content', () => {
        render(
            <TutorialIntro
                needs={['Node.js 24.15 or later', 'git', <>A coding agent, such as <code>claude</code></>]}
                makes={<>A flow that plans a change.</>}
            />,
        );

        expect(screen.getByText('You need')).toBeInTheDocument();
        expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
            'Node.js 24.15 or later',
            'git',
            'A coding agent, such as claude',
        ]);
        expect(screen.getByText('claude').tagName).toBe('CODE');
        expect(screen.getByText('You will make')).toBeInTheDocument();
        expect(screen.getByText('A flow that plans a change.')).toBeInTheDocument();
    });

    it('spans both columns with only what the reader makes', () => {
        render(<TutorialIntro makes="A flow that plans a change." />);

        expect(screen.queryByText('You need')).toBeNull();
        expect(screen.getByText('You will make').parentElement).toHaveClass('sm:col-span-2');
    });

    it('draws nothing with neither', () => {
        const { container } = render(<TutorialIntro needs={[]} makes={null} />);

        expect(container).toBeEmptyDOMElement();
    });
});

describe('PageFooter', () => {
    it('links to report a problem and to edit the page', () => {
        render(
            <PageFooter
                editUrl="https://github.com/workflowable/loom/edit/0.x/docs/gates.md"
                issueUrl="https://github.com/workflowable/loom/issues/new"
            />,
        );

        expect(
            screen.getByRole('link', { name: 'Something wrong or missing? Report it' }),
        ).toHaveAttribute('href', 'https://github.com/workflowable/loom/issues/new');
        expect(screen.getByRole('link', { name: 'Edit this page' })).toHaveAttribute(
            'href',
            'https://github.com/workflowable/loom/edit/0.x/docs/gates.md',
        );
    });

    it('shows only the links it has, and nothing without either', () => {
        const { container, rerender } = render(<PageFooter editUrl="/edit" />);

        expect(screen.getAllByRole('link')).toHaveLength(1);

        rerender(<PageFooter />);
        expect(container).toBeEmptyDOMElement();
    });
});

describe('the stories', () => {
    it.each(Object.entries(composeStories(stories)))('%s draws its subject', (_name, Story) => {
        const { container } = render(<Story />);

        expect(container.textContent!.trim()).not.toBe('');
    });

    it('shows a page without footer links ending at its last paragraph', () => {
        const { FooterWithoutLinks } = composeStories(stories);
        const { container } = render(<FooterWithoutLinks />);

        expect(container.querySelector('article p')).not.toBeNull();
        expect(screen.queryAllByRole('link')).toHaveLength(0);
    });
});

describe('in an article', () => {
    /** Draws a part of a tutorial page in an article, as a docs site does. */
    const article = (children: ReactNode) =>
        render(<article className="prose docs-prose">{children}</article>).container.querySelector('article')!;

    it("keeps the article styles off the intro's labels, resets its list, and leaves them on what the page gives it", () => {
        article(
            <TutorialIntro
                needs={['Node.js 24.15 or later', <>A coding agent, such as <a href="/agents">Claude Code</a></>]}
                makes={<>A flow in <code>loom/flows/default.yaml</code>.</>}
            />,
        );

        for (const label of ['You need', 'You will make']) {
            expect(screen.getByText(label).closest('.not-prose'), label).not.toBeNull();
        }

        const list = screen.getByRole('list');

        expect(list).toHaveClass('list-none', 'ps-0', 'mb-0');

        for (const item of within(list).getAllByRole('listitem')) {
            expect(item).toHaveClass('mt-0', 'mb-0', 'ps-0');
        }

        expect(screen.getByText('loom/flows/default.yaml').closest('p')).toHaveClass('mt-2', 'mb-0');
        // What the page gives it is article text: its links and code take the article's styles.
        expect(screen.getByRole('link', { name: 'Claude Code' }).closest('.not-prose')).toBeNull();
        expect(screen.getByText('loom/flows/default.yaml').closest('.not-prose')).toBeNull();
    });

    it('keeps the article styles off the footer and the bar', () => {
        const page = article(
            <>
                <ProgressBar done={1} total={5} />
                <PageFooter editUrl="/edit" issueUrl="/issues/new" />
            </>,
        );

        expect(screen.getByRole('progressbar').closest('.not-prose')).not.toBeNull();
        expect(screen.getByText('1 of 5 steps done').closest('.not-prose')).not.toBeNull();

        for (const link of within(page).getAllByRole('link')) {
            expect(link.closest('.not-prose'), link.textContent!).not.toBeNull();
        }
    });

    it("puts the intro's resets after the article's own list styles, so they win", async () => {
        const compiler = await compile("@import 'tailwindcss';\n@import './theme.css';\n@import './docs.css';\n", {
            base: resolve(__dirname, '../..'),
            onDependency: () => {},
        });
        const css = optimize(compiler.build(['prose', 'docs-prose', 'not-prose', 'list-none', 'ps-0', 'mt-0', 'mb-0', 'mt-2'])).code;
        const last = (selector: string) => css.lastIndexOf(selector);
        const first = (selector: string) => css.indexOf(`${selector} {`);

        expect(last(':where(ul)')).toBeGreaterThan(-1);

        for (const reset of ['.list-none', '.ps-0', '.mt-0', '.mb-0', '.mt-2']) {
            expect(first(reset), reset).toBeGreaterThan(last('.prose :where('));
        }
    });
});

describe('the colours', () => {
    /** A tutorial page's parts, as the reader sees them before and after marking a step. */
    function Parts() {
        return (
            <>
                <Tutorial />
                <TutorialIntro needs={['git', <code key="node">node</code>]} makes="A flow." />
                <PageFooter editUrl="/edit" issueUrl="/issues/new" />
            </>
        );
    }

    /**
     * The colours a reader sees, with what each is drawn on: the page's three
     * backgrounds unless it has its own; and each element whose colour it read.
     */
    function colours(): { text: ContrastPair[]; icons: ContrastPair[]; read: Set<Element> } {
        const read = new Set<Element>();
        const colour = (element: Element, utility = 'text') => {
            read.add(element);

            return docsColor(element.getAttribute('class')!, utility);
        };
        const buttons = marks();
        const items = within(screen.getByText('You need').parentElement!).getAllByRole('listitem');
        const makes = screen.getByText('A flow.');
        const links = screen.getAllByRole('link');
        const onButton = (button: HTMLElement) => [colour(button, 'bg')];

        return {
            text: [
                ...screen.getAllByText(/^Step \d of 2$/).map((label): ContrastPair => [`step label "${label.textContent}"`, colour(label)]),
                ...buttons.map((button): ContrastPair => [`button "${button.textContent}"`, colour(button), onButton(button)]),
                ['bar label', colour(screen.getByText(/of 2 steps done/))],
                ['intro label "You need"', colour(screen.getByText('You need')), ['white']],
                ...items.flatMap((item): ContrastPair[] => [
                    [`intro item "${item.textContent}"`, colour(item), ['white']],
                    [`intro code in "${item.textContent}"`, colour(item, '[&_code]:text'), [colour(item, '[&_code]:bg')]],
                ]),
                ['intro label "You will make"', colour(screen.getByText('You will make')), ['white']],
                ['what it makes', colour(makes), ['white']],
                ['code in what it makes', colour(makes, '[&_code]:text'), [colour(makes, '[&_code]:bg')]],
                ...links.map((link): ContrastPair => [`link "${link.textContent}"`, colour(link)]),
            ],
            // Each icon takes the colour of the text beside it.
            icons: [
                ...buttons.map((button): ContrastPair => [`button "${button.textContent}" icon`, colour(button), onButton(button)]),
                ...links.map((link): ContrastPair => [`link "${link.textContent}" icon`, colour(link)]),
            ],
            read,
        };
    }

    it('reads the colour of every element of the parts that sets its own text colour', () => {
        const { container } = render(<Parts />);
        const { read } = colours();
        const own = [...container.querySelectorAll('*')].filter(
            (element) => element.tagName !== 'svg' && /(?:^|\s)text-(?:docs-|slate-|white|\[#)/.test(element.getAttribute('class') ?? ''),
        );

        expect(own.length).toBeGreaterThan(0);
        expect(own.filter((element) => !read.has(element)).map((element) => `<${element.tagName.toLowerCase()}> ${element.textContent}`)).toEqual([]);
    });

    it('keeps text at 4.5:1 and icons at 3:1, on the page, the surface and white, before and after a step is marked', () => {
        render(<Parts />);

        const check = () => {
            const { text, icons } = colours();

            return [...below(4.5, text), ...below(3, icons)];
        };

        expect(check()).toEqual([]);

        act(() => marks()[0]!.click());

        expect(marks()[0]).toHaveAttribute('aria-pressed', 'true');
        expect(check()).toEqual([]);
    });

    it('draws the docs focus, FOCUS.ring, on each button and link', () => {
        const { container } = render(<Parts />);

        expect(container.querySelectorAll('a[href], button').length).toBe(4);
        expect(focusRingFaults(container)).toEqual([]);
    });

    it("draws the bar's share done at 3:1 against its track", () => {
        render(<ProgressBar done={2} total={5} />);

        const track = screen.getByRole('progressbar');
        const fill = track.firstElementChild!;

        expect(below(3, [['share done', docsColor(fill.className, 'bg'), [docsColor(track.className, 'bg')]]])).toEqual([]);
    });
});

describe('the server render', () => {
    it('renders every step not done, then shows the kept ones once hydrated, without a mismatch', async () => {
        window.localStorage.setItem(KEY, JSON.stringify(['2-write-the-workers']));

        const host = document.createElement('div');
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
        const recoverable = vi.fn();

        host.innerHTML = renderToString(<Tutorial />);
        document.body.append(host);

        expect(within(host).getAllByRole('button').map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
        expect(host).toHaveTextContent('0 of 2 steps done');

        try {
            const root = await act(async () => hydrateRoot(host, <Tutorial />, { onRecoverableError: recoverable }));

            expect(within(host).getAllByRole('button').map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
            expect(host).toHaveTextContent('1 of 2 steps done');
            expect(recoverable).not.toHaveBeenCalled();
            expect(errors).not.toHaveBeenCalled();

            act(() => root.unmount());
        } finally {
            errors.mockRestore();
            host.remove();
        }
    });
});
