import { composeStories } from '@storybook/react-vite';
import { act, render, screen, within } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { compileDocsCss } from '../../lib/docs/css-checks';
import { lastObserver, stubIntersectionObserver, stubReducedMotion } from '../../lib/docs/fake-intersection-observer';
import { parseTerminal } from '../../lib/docs/terminal-spec';
import { TerminalFigure, terminalSteps } from './terminal-figure';
import * as stories from './terminal-figure.stories';

const { DoesNotParse } = composeStories(stories);

const gate = [
    'caption: fig. 2 — the run stops at the gate',
    'window: agent — my-app',
    '> Run the factory on "Add a --version flag"',
    '$ loom next r-0001',
    '⏺ planner › wrote a plan in PLAN.md',
    '$ loom advance r-0001 --to build --reason "plan written" --handoff-file plan.md',
    '⎿ r-0001 waits at the gate plan-ok on plan',
    '! Stopped at gate plan-ok.',
    '? Build to this plan?',
    '1. Approve',
    '2. Reject, back to plan',
].join('\n');

/** The text a screen reader reads in an element: all but what is aria-hidden, invisible or display: none. */
function heardText(element: Element): string {
    if (element.getAttribute('aria-hidden') === 'true' || element.classList.contains('invisible') || element.classList.contains('hidden')) {
        return '';
    }

    return [...element.childNodes]
        .map((node) => (node instanceof Element ? heardText(node) : (node.textContent ?? '')))
        .join('');
}

/** Each line of the gate session, as a screen reader should hear it. */
const gateLines = [
    'Run the factory on "Add a --version flag"',
    'loom next r-0001',
    'planner › wrote a plan in PLAN.md',
    'r-0001 waits at the gate plan-ok on plan',
    'Stopped at gate plan-ok.',
    'Build to this plan?',
    '1. Approve',
    '2. Reject, back to plan',
];

describe('TerminalFigure', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('draws each window, named by its title, in a figure with its caption', () => {
        render(<TerminalFigure source={'caption: fig. 2 — two windows\nwindow: agent — my-app\n$ loom next r-0001\nwindow: you\nyou $ loom status'} />);

        // A figure with a caption is named by it, and a window is a named group, not a landmark.
        const figure = screen.getByRole('figure', { name: '[ fig. 2 — two windows ]' });

        expect(within(figure).getByRole('group', { name: 'agent — my-app' })).toHaveTextContent('$ loom next r-0001');
        expect(within(figure).getByRole('group', { name: 'you' })).toHaveTextContent('you $ loom status');
    });

    it('draws each line with the prefix and colours of its kind', () => {
        render(<TerminalFigure source={gate} />);

        const line = (text: string) => screen.getByText(text).parentElement as HTMLElement;

        expect(line('Run the factory on "Add a --version flag"')).toHaveTextContent(/^> Run/);
        expect(line('Run the factory on "Add a --version flag"')).toHaveClass('text-slate-100');
        expect(line('loom next r-0001')).toHaveTextContent(/^\$ loom next/);
        expect(line('loom next r-0001').firstElementChild).toHaveClass('text-sky-300');
        expect(line('planner › wrote a plan in PLAN.md').firstElementChild).toHaveClass('text-green-400');
        expect(line('Stopped at gate plan-ok.')).toHaveClass('text-amber-300');
    });

    it("hides each line's prefix from screen readers, as TerminalPrefix does", () => {
        render(<TerminalFigure source={gate} />);

        for (const text of ['Run the factory on "Add a --version flag"', 'loom next r-0001', 'Stopped at gate plan-ok.']) {
            expect(screen.getByText(text).previousElementSibling).toHaveAttribute('aria-hidden', 'true');
        }
    });

    it('draws output with its lead-in and colours', () => {
        render(<TerminalFigure source={gate} />);

        const output = screen.getByText('r-0001').closest('.flex') as HTMLElement;

        expect(output).toHaveTextContent('⎿ r-0001 waits at the gate plan-ok on plan');
        expect(screen.getByText('r-0001')).toHaveClass('text-[#fbbf24]');
    });

    it('draws a question as a prompt box, the chosen choice marked', () => {
        render(<TerminalFigure source={gate.replace('1. Approve\n2.', '1. Approve\n❯ 2.')} />);

        const question = screen.getByText('Build to this plan?');

        expect(question).toHaveClass('rounded-[10px]');
        expect(within(question).getByText(/1\. Approve$/)).toHaveClass('text-zinc-300');
        // The ❯ is a prefix of its own, hidden from screen readers, which hear (chosen).
        expect(within(question).getByText('2. Reject, back to plan')).toHaveClass('text-sky-400');
        expect(within(question).getByText('2. Reject, back to plan')).toHaveTextContent('❯ 2. Reject, back to plan (chosen)');
    });

    it('takes a spec the host read itself', () => {
        render(<TerminalFigure spec={parseTerminal('$ loom next r-0001')!} />);

        expect(screen.getByRole('group', { name: 'terminal' })).toHaveTextContent('loom next r-0001');
    });

    it('shows a source with no lines as plain text', () => {
        const source = 'caption: fig. 2 — the run stops at the gate';
        const { container } = render(<TerminalFigure source={source} />);

        expect(screen.queryByRole('figure')).toBeNull();
        expect(container.querySelector('pre')?.textContent).toBe(source);
    });

    it('says on the DoesNotParse story why its spec does not parse, and shows the whole spec as it is', () => {
        const { container } = render(<DoesNotParse />);

        expect(screen.queryByRole('figure')).toBeNull();
        expect(container.querySelector('pre')?.textContent).toBe(DoesNotParse.args.source);
        expect(DoesNotParse.args.source?.split('\n').length).toBeGreaterThan(1);
        expect(screen.getByText(/no lines, so it does not parse/)).toBeVisible();
    });

    it("lines its output up in the terminal's fixed cells: the lead-in, and the indent of each later line", () => {
        const { container } = render(<TerminalFigure source={'$ loom status\n⎿ r-0001 waits at plan\nr-0002 waits at build\nr-0003 done'} />);
        const cells = [...container.querySelectorAll('[aria-hidden="true"]')].filter((cell) => /^\s*⎿?\s*$/.test(cell.textContent ?? '') && (cell.textContent ?? '').length === 5);

        // One ⎿ line, then an output of two lines: a lead-in, then an indent.
        expect(cells.map((cell) => cell.textContent)).toEqual(['  ⎿  ', '  ⎿  ', '     ']);

        for (const cell of cells) {
            expect(cell).toHaveClass('w-[5ch]', 'flex-none');
        }
    });

    it('colours each answer after loom gate, approve and reject alike', () => {
        render(<TerminalFigure source={'a person answers it in a terminal: loom gate approve|reject r-0001 --reason <text>'} />);

        expect(screen.getByText('approve', { selector: 'span' }).className).toBe(screen.getByText('reject', { selector: 'span' }).className);
        expect(screen.getByText('reject', { selector: 'span' })).toHaveClass('text-[#38bdf8]');
    });

    it('draws its border with a style and width of its own, so it shows in a shadow root', async () => {
        const { container } = render(<TerminalFigure source="caption: none" />);
        const classes = [...container.querySelectorAll('*')].flatMap((element) => (element.getAttribute('class') ?? '').split(/\s+/));
        const rules = await compileDocsCss([...new Set(classes)].filter(Boolean));

        expect(container.querySelector('pre')).not.toBeNull();
        // Only Tailwind's @property rules set --tw-border-style, and a shadow root does not register them.
        expect(rules.filter((rule) => /var\(\s*--tw-border-style\s*\)/.test(rule.body)).map((rule) => rule.selector)).toEqual([]);
    });

    it('shows every line at once where it cannot play', () => {
        const { container } = render(<TerminalFigure source={gate} />);

        expect(container.querySelector('.invisible, .opacity-0')).toBeNull();
    });

    it('gives a screen reader every line before the session plays, and the whole of a line as it types', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        stubIntersectionObserver();

        render(<TerminalFigure source={gate} />);

        const heard = () => heardText(screen.getByRole('group', { name: 'agent — my-app' })).replace(/\s+/g, ' ');

        lastObserver().report({ ratio: 0 });

        for (const line of gateLines) {
            expect(heard()).toContain(line);
        }

        // It types the first line: a screen reader still hears the whole of it, once.
        lastObserver().report({ ratio: 1 });
        act(() => vi.advanceTimersByTime(200));

        expect(screen.getByText('Run the factory on "Add a --version flag"', { selector: '.sr-only' })).toBeInTheDocument();
        expect(heard().split('Run the factory').length - 1).toBe(1);

        for (const line of gateLines) {
            expect(heard()).toContain(line);
        }
    });

    it('types the commands and shows each line in turn, then the whole session', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        stubIntersectionObserver();

        const { container } = render(<TerminalFigure source={gate} />);

        lastObserver().report({ ratio: 0 });
        lastObserver().report({ ratio: 1 });
        act(() => vi.advanceTimersByTime(230));

        // Part of the first line is typed, the rest kept in its place; the lines after it are still to come.
        const whole = screen.getByText('Run the factory on "Add a --version flag"', { selector: '.sr-only' });
        const typedSoFar = whole.nextElementSibling?.firstElementChild?.textContent ?? '';

        expect(typedSoFar.length).toBeGreaterThan(0);
        expect('Run the factory on "Add a --version flag"'.startsWith(typedSoFar)).toBe(true);
        expect(typedSoFar).not.toBe('Run the factory on "Add a --version flag"');
        expect(screen.getByText('Stopped at gate plan-ok.').parentElement).toHaveClass('opacity-0');

        act(() => vi.advanceTimersByTime(20_000));

        // Every line shown, and no line typing: its whole text, for screen readers, is gone with its typed copy.
        expect(container.querySelector('.invisible, .opacity-0')).toBeNull();
        expect(screen.queryByText('Run the factory on "Add a --version flag"', { selector: '.sr-only' })).toBeNull();
        expect(screen.getByText('Run the factory on "Add a --version flag"')).not.toHaveClass('sr-only');
    });

    it('stays still, with every line shown, for a reader who prefers reduced motion', () => {
        stubIntersectionObserver();
        stubReducedMotion(true);

        const { container } = render(<TerminalFigure source={gate} />);

        expect(() => lastObserver()).toThrow('No IntersectionObserver was made');
        expect(container.querySelector('.invisible, .opacity-0')).toBeNull();
    });

    it('shows the whole of a longer session given to the same figure, with or without motion', () => {
        const short = 'window: agent\n$ loom next r-0001\nr-0001 waits\n! Stopped.';
        const long = ['window: agent', ...Array.from({ length: 25 }, (_, n) => `line ${n + 1}`)].join('\n');

        for (const reduce of [false, true]) {
            stubIntersectionObserver();
            stubReducedMotion(reduce);

            const { container, rerender, unmount } = render(<TerminalFigure source={short} />);

            rerender(<TerminalFigure source={long} />);

            expect(container).toHaveTextContent('line 25');
            expect(container.querySelector('.invisible, .opacity-0'), `reduced motion ${reduce}`).toBeNull();
            unmount();
        }
    });

    it('draws the same session on the server and in the page', async () => {
        const html = renderToString(<TerminalFigure source={gate} />);
        const container = document.createElement('div');
        const errors: unknown[] = [];
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        expect(html).toContain('Stopped at gate plan-ok.');

        container.innerHTML = html;
        document.body.append(container);

        const root = await act(async () =>
            hydrateRoot(container, <TerminalFigure source={gate} />, { onRecoverableError: (error) => errors.push(error) }),
        );

        try {
            expect(errors).toEqual([]);
            expect(consoleError).not.toHaveBeenCalled();
            expect(within(container).getByRole('group', { name: 'agent — my-app' })).toHaveTextContent('Build to this plan?');
        } finally {
            act(() => root.unmount());
            container.remove();
        }
    });

    it('counts the steps of a session with a very long output', () => {
        const spec = parseTerminal(Array.from({ length: 200_000 }, (_, n) => `line ${n}`).join('\n'));

        expect(terminalSteps(spec!).steps).toHaveLength(200_000);
    });

    it('hides the lines until it plays, keeping their space, where it can play', () => {
        stubIntersectionObserver();

        render(<TerminalFigure source={gate} />);

        // Drawn whole until the observer finds it out of view, then see-through until it plays.
        expect(screen.getByText('Stopped at gate plan-ok.').parentElement).not.toHaveClass('opacity-0');

        lastObserver().report({ ratio: 0 });

        expect(screen.getByText('Stopped at gate plan-ok.').parentElement).toHaveClass('opacity-0');
        expect(screen.getByText('Build to this plan?')).toHaveClass('opacity-0');
    });
});
