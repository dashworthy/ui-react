import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetStored } from '../../lib/docs/stored';
import { below, docsColor, focusRingFaults } from '../../test-contrast';
import type { ContrastPair } from '../../test-contrast';
import { inShadow } from '../../test-shadow';
import { OnThisPage } from './on-this-page';
import type { TocEntry } from './on-this-page';
import { progressKey, StepHeading, TutorialProvider, useProgress } from './tutorial';

const KEY = progressKey('0.x', 'getting-started');

const toc: TocEntry[] = [
    { id: 'install-loom', title: 'Install Loom', level: 2 },
    { id: '1-write-the-flow', title: '1. Write the flow', level: 2, step: 1 },
    { id: '2-write-the-workers', title: '2. Write the workers', level: 2, step: 2 },
    { id: 'next-steps', title: 'Next steps', level: 2 },
];

/** A tutorial page's steps and rail, as a docs page puts them together. */
function Tutorial() {
    const [done] = useProgress(KEY);

    return (
        <TutorialProvider storageKey={KEY}>
            <StepHeading id="1-write-the-flow" number={1} total={2}>
                Write the flow
            </StepHeading>
            <StepHeading id="2-write-the-workers" number={2} total={2}>
                Write the workers
            </StepHeading>
            <OnThisPage toc={toc} done={done} />
        </TutorialProvider>
    );
}

/** The frames the rail asked for, which a test runs with nextFrame(). */
let frames: FrameRequestCallback[] = [];

beforeEach(() => {
    window.localStorage.clear();
    resetStored();
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => {
        frames[handle - 1] = () => {};
    });
});

afterEach(() => {
    resetStored();
    window.localStorage.clear();
    vi.unstubAllGlobals();
    // Headings a test put in the page go, even when one of its checks failed.
    document.querySelectorAll('[data-test-heading]').forEach((element) => element.remove());
});

/** Scrolls the page: the browser fires scroll at the document, and it bubbles to the window. */
const scrollPage = () => document.dispatchEvent(new Event('scroll', { bubbles: true }));

/** Runs the frames asked for so far, as the browser does before it paints. */
function nextFrame() {
    const due = frames;

    frames = [];
    act(() => due.forEach((callback) => callback(0)));
}

/**
 * Puts a heading in the page for each id, at the top its entry in `tops`
 * gives, read when the rail measures, and counts the measures.
 */
function headings(tops: Record<string, number>, parent: HTMLElement = document.body) {
    const measure = vi.fn();

    for (const id of Object.keys(tops)) {
        const heading = document.createElement('h2');

        heading.id = id;
        heading.dataset.testHeading = '';
        heading.getBoundingClientRect = () => {
            measure(id);

            return { top: tops[id] } as DOMRect;
        };
        parent.append(heading);
    }

    return measure;
}

const ABC: TocEntry[] = [
    { id: 'a', title: 'A', level: 2 },
    { id: 'b', title: 'B', level: 2 },
    { id: 'c', title: 'C', level: 2 },
];

const rail = () => screen.getByRole('navigation', { name: 'On this page' });
const entry = (id: string) => rail().querySelector<HTMLAnchorElement>(`a[href="#${id}"]`)!;

describe('OnThisPage', () => {
    it('links each heading, with an h3 set in under its h2', () => {
        render(
            <OnThisPage
                toc={[
                    { id: 'add-a-gate-to-a-stage', title: 'Add a gate to a stage', level: 2 },
                    { id: 'show-the-values', title: 'Show the values and files to check', level: 3 },
                ]}
            />,
        );

        expect(within(rail()).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
            '#add-a-gate-to-a-stage',
            '#show-the-values',
        ]);
        expect(entry('add-a-gate-to-a-stage').parentElement).not.toHaveClass('pl-3');
        expect(entry('show-the-values').parentElement).toHaveClass('pl-3');
    });

    it('draws nothing for a page without headings', () => {
        const { container } = render(<OnThisPage toc={[]} />);

        expect(container).toBeEmptyDOMElement();
    });

    it('marks the last heading scrolled past the top as the one in view', () => {
        const tops: Record<string, number> = { a: -400, b: 80, c: 600 };

        headings(tops);
        render(<OnThisPage toc={ABC} />);

        expect(entry('b')).toHaveAttribute('aria-current', 'location');
        expect(entry('a')).not.toHaveAttribute('aria-current');

        tops.c = 100;
        act(() => scrollPage());
        nextFrame();

        expect(entry('c')).toHaveAttribute('aria-current', 'location');
        expect(entry('b')).not.toHaveAttribute('aria-current');
    });

    it('measures the headings once a frame, however many scroll events come in it', () => {
        const tops: Record<string, number> = { a: -400, b: 80, c: 600 };
        const measure = headings(tops);

        render(<OnThisPage toc={ABC} />);
        measure.mockClear();

        tops.c = 100;
        act(() => {
            for (let n = 0; n < 10; n += 1) {
                scrollPage();
            }
        });

        expect(measure).not.toHaveBeenCalled();

        nextFrame();

        expect(measure.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'c']);
        expect(entry('c')).toHaveAttribute('aria-current', 'location');
    });

    it('follows a scroll inside the element that holds the headings, not only the window', () => {
        const tops: Record<string, number> = { a: -400, b: 80, c: 600 };
        const main = document.createElement('main');

        main.dataset.testHeading = '';
        document.body.append(main);
        headings(tops, main);
        render(<OnThisPage toc={ABC} />);

        tops.c = 100;
        // An element's scroll event does not bubble.
        act(() => main.dispatchEvent(new Event('scroll')));
        nextFrame();

        expect(entry('c')).toHaveAttribute('aria-current', 'location');
    });

    it("marks the last heading at the end of the page, where a short last section cannot reach the top", () => {
        const page = document.documentElement;
        const tops: Record<string, number> = { a: -900, b: -300, c: 400 };

        headings(tops);
        render(<OnThisPage toc={ABC} />);
        expect(entry('b')).toHaveAttribute('aria-current', 'location');

        Object.defineProperty(window, 'scrollY', { configurable: true, value: 1000 });
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
        Object.defineProperty(page, 'scrollHeight', { configurable: true, value: 1800 });

        try {
            act(() => scrollPage());
            nextFrame();

            expect(entry('c')).toHaveAttribute('aria-current', 'location');
        } finally {
            Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
            Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });
            delete (page as { scrollHeight?: number }).scrollHeight;
        }
    });

    it('stops listening and drops its frame when it goes', () => {
        const tops: Record<string, number> = { a: -400, b: 80, c: 600 };
        const measure = headings(tops);
        const { unmount } = render(<OnThisPage toc={ABC} />);

        measure.mockClear();
        act(() => scrollPage());
        unmount();
        nextFrame();
        act(() => scrollPage());
        nextFrame();

        expect(measure).not.toHaveBeenCalled();
    });

    it('keeps the article styles off the rail', () => {
        render(
            <article className="prose docs-prose">
                <OnThisPage toc={toc} />
            </article>,
        );

        expect(rail()).toHaveClass('not-prose');
    });

    it('strips a step number from a long, hostile title in linear time', () => {
        const hostile = `${'1'.repeat(200_000)}${' '.repeat(200_000)}x`;
        const started = performance.now();

        render(<OnThisPage toc={[{ id: 'a', title: hostile, level: 2, step: 1 }]} done={[]} />);

        expect(performance.now() - started).toBeLessThan(2_000);
        expect(entry('a').textContent).toContain('x');
    });
});

describe('the server render', () => {
    it('renders every heading with none marked, then marks the one in view once hydrated, without a mismatch', async () => {
        headings({ a: -400, b: 80, c: 600 });

        const host = document.createElement('div');
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
        const recoverable = vi.fn();

        host.innerHTML = renderToString(<OnThisPage toc={ABC} done={['a']} />);
        host.dataset.testHeading = '';
        document.body.append(host);

        expect(host.querySelectorAll('a')).toHaveLength(3);
        expect(host.querySelector('[aria-current]')).toBeNull();

        try {
            const root = await act(async () => hydrateRoot(host, <OnThisPage toc={ABC} done={['a']} />, { onRecoverableError: recoverable }));

            expect(host.querySelector('[aria-current]')?.getAttribute('href')).toBe('#b');
            expect(recoverable).not.toHaveBeenCalled();
            expect(errors).not.toHaveBeenCalled();

            act(() => root.unmount());
        } finally {
            errors.mockRestore();
        }
    });
});

describe('the tutorial rail', () => {
    it('marks a step done and shows it in the rail', () => {
        render(<Tutorial />);

        expect(rail()).toHaveTextContent('0 of 2 steps done');
        // Each step shows its number in a circle, and its title without it.
        expect(entry('1-write-the-flow').querySelector('[aria-hidden="true"]')).toHaveTextContent('1');

        act(() => screen.getByRole('button', { name: 'Mark as done, step 1' }).click());

        expect(rail()).toHaveTextContent('1 of 2 steps done');
        expect(within(rail()).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
        // The rail shows a check for the step in place of its number.
        expect(entry('1-write-the-flow').querySelector('[aria-hidden="true"] svg')).not.toBeNull();
        expect(entry('2-write-the-workers').querySelector('[aria-hidden="true"] svg')).toBeNull();
    });

    it('names each step by its number and title, with a space, and says when it is done', () => {
        render(<Tutorial />);

        expect(within(rail()).getByRole('link', { name: '1. Write the flow' })).toBe(entry('1-write-the-flow'));
        expect(within(rail()).getByRole('link', { name: '2. Write the workers' })).toBe(entry('2-write-the-workers'));

        act(() => screen.getByRole('button', { name: 'Mark as done, step 1' }).click());

        expect(within(rail()).getByRole('link', { name: '1. Write the flow, done' })).toBe(entry('1-write-the-flow'));
        expect(within(rail()).getByRole('link', { name: '2. Write the workers' })).toBe(entry('2-write-the-workers'));
    });

    it('keeps text at 4.5:1 and icons at 3:1, on the page, the surface and white, before and after a step is marked', () => {
        headings({ 'install-loom': -400, '1-write-the-flow': 80 });
        render(<Tutorial />);

        const check = () => {
            // A step's circle: its number, or once the step is done a check, on the circle's own fill.
            const circles = [...rail().querySelectorAll<HTMLElement>('a > span[aria-hidden="true"]')];
            const onFill = (circle: HTMLElement): ContrastPair => [
                `step ${circle.closest('a')!.getAttribute('aria-label')} mark`,
                docsColor(circle.className, 'text'),
                [docsColor(circle.className, 'bg')],
            ];

            return [
                ...below(4.5, [
                    ['title', docsColor(within(rail()).getByText('On this page').className, 'text')],
                    ['bar label', docsColor(within(rail()).getByText(/steps done/).className, 'text')],
                    ...within(rail())
                        .getAllByRole('link')
                        .map((link): ContrastPair => [`link "${link.textContent}"`, docsColor(link.className, 'text')]),
                    ...circles.filter((circle) => !circle.querySelector('svg')).map(onFill),
                ]),
                ...below(3, circles.filter((circle) => circle.querySelector('svg')).map(onFill)),
            ];
        };

        expect(check()).toEqual([]);

        act(() => screen.getByRole('button', { name: 'Mark as done, step 1' }).click());

        expect(entry('1-write-the-flow').querySelector('svg')).not.toBeNull();
        expect(check()).toEqual([]);
    });

    it('draws the docs focus, FOCUS.ring, on each link', () => {
        render(<Tutorial />);

        expect(within(rail()).getAllByRole('link').length).toBeGreaterThan(0);
        expect(focusRingFaults(rail())).toEqual([]);
    });

    it('shows no button and no bar outside a tutorial', () => {
        render(
            <>
                <StepHeading id="a" number={1} total={1}>
                    A
                </StepHeading>
                <OnThisPage toc={toc} />
            </>,
        );

        expect(screen.queryAllByRole('button')).toHaveLength(0);
        expect(screen.queryByRole('progressbar')).toBeNull();
        expect(entry('1-write-the-flow').textContent).toBe('1. Write the flow');
    });
});

describe('in a shadow root', () => {
    /** The rail and its headings in an open shadow root, the headings in a <main> there that scrolls. */
    function shadowed(tops: Record<string, number>) {
        const { host, shadow, mount } = inShadow();
        const main = document.createElement('main');

        // The afterEach takes the host away, with all it holds.
        host.dataset.testHeading = '';
        shadow.append(main);

        const measure = headings(tops, main);

        render(<OnThisPage toc={ABC} />, { container: mount });

        const link = (name: string) => within(mount).getByRole('link', { name });

        return { shadow, main, measure, link };
    }

    afterEach(() => history.replaceState(null, '', location.pathname));

    it('finds its headings in the root, and follows a scroll there, which never reaches the document', () => {
        const tops: Record<string, number> = { a: -400, b: 80, c: 600 };
        const { main, link } = shadowed(tops);

        expect(link('B')).toHaveAttribute('aria-current', 'location');

        tops.c = 100;
        // A scroll event is not composed: it stays in the shadow root, and does not bubble.
        act(() => main.dispatchEvent(new Event('scroll')));
        nextFrame();

        expect(link('C')).toHaveAttribute('aria-current', 'location');
    });

    it('scrolls to the heading an entry links to, as a browser looks for a fragment outside the root', () => {
        const { shadow, link } = shadowed({ a: 0, b: 0, c: 0 });
        const heading = shadow.getElementById('b')!;

        heading.scrollIntoView = vi.fn();
        fireEvent.click(link('B'));

        expect(heading.scrollIntoView).toHaveBeenCalledTimes(1);
        expect(heading).toHaveAttribute('data-targeted');
        expect(location.hash).toBe('#b');
    });
});
