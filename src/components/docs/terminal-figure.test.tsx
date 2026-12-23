import { act, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { lastObserver, stubIntersectionObserver } from '../../lib/docs/fake-intersection-observer';
import { parseTerminal } from '../../lib/docs/terminal-spec';
import { TerminalFigure } from './terminal-figure';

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
