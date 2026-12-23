import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    below,
    colourOf,
    compileDocsCss,
    focusOutline,
    onDocsBackgrounds,
    TERMINAL_BACKGROUND,
} from '../../lib/docs/css-checks';
import { FOCUS } from '../../lib/docs/tokens';
import { parseTroubleshoot } from '../../lib/docs/troubleshoot-spec';
import { ShellCliProvider } from './shell-code';
import type { ShellCli } from './shell-code';
import { TroubleshootCards } from './troubleshoot';

const loom: ShellCli = {
    name: 'loom',
    subcommands: ['start', 'next', 'end', 'status', 'init'],
};

const entries = [
    'symptom: Loom cannot find the run',
    'message: there is no run <run> in this project',
    "fix: Check the run id with `loom status`. Run Loom from the project's root.",
    'try:',
    '  $ loom next r-0009',
    '  ✕ loom: there is no run r-0009 in this project',
    'then:',
    '  $ loom status',
    '  ✓ r-0001 · Fix the login redirect · loom/flows/default.yaml · waiting at build for 0s',
    '',
    'symptom: The run has ended',
    'message: run <run> has ended: <outcome>',
    'fix: Start a new run in `.loom/runs`.',
    'try:',
    '  $ loom advance r-0002 --to end --reason "small fix" --handoff "Fixed"',
    '  ✕ loom: run r-0002 has ended: abandoned',
    'then:',
    '  # start again',
    '  $ loom start --title "Fix a typo"',
    '  r-0003',
].join('\n');

/** An entry's row, by its symptom. */
function row(symptom: string): HTMLDetailsElement {
    return screen.getByText(symptom).closest('details') as HTMLDetailsElement;
}

/** A row's terminal: the mistake, a dashed rule, then the right way. */
function terminalOf(symptom: string): HTMLElement {
    return (row(symptom).querySelector('[class*="border-top-style:dashed"]') as HTMLElement).parentElement as HTMLElement;
}

/** The text a screen reader reads in an element: all but what is aria-hidden or display: none. */
function heardText(element: Element): string {
    if (element.getAttribute('aria-hidden') === 'true' || element.classList.contains('hidden')) {
        return '';
    }

    return [...element.childNodes]
        .map((node) => (node instanceof Element ? heardText(node) : (node.textContent ?? '')))
        .join('');
}

describe('TroubleshootCards', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        window.history.replaceState(null, '', '/');
    });

    it('draws a row for each symptom, the first open', () => {
        render(<TroubleshootCards source={entries} />);

        expect(row('Loom cannot find the run')).toHaveAttribute('open');
        expect(row('The run has ended')).not.toHaveAttribute('open');
    });

    it('gives each row its exact message for search and screen readers, once', () => {
        render(<TroubleshootCards source={entries} />);

        const summary = row('The run has ended').querySelector('summary') as HTMLElement;

        expect(within(summary).getByText('run <run> has ended: <outcome>')).toHaveClass('sr-only');
        // A title would read the message a second time.
        expect(summary).not.toHaveAttribute('title');
    });

    it('rings a focused row with one solid outline, at 3:1 on the light backgrounds', async () => {
        render(<TroubleshootCards source={entries} />);

        const summary = row('The run has ended').querySelector('summary') as HTMLElement;
        const ring = focusOutline(summary, await compileDocsCss(summary.className.split(/\s+/)));

        expect(ring).toEqual({ style: 'solid', width: '2px', colour: 'var(--color-docs-accent)' });
        expect(below(3, onDocsBackgrounds('focus ring', colourOf(summary.className, 'outline')))).toEqual([]);
    });

    it("draws its focus as the docs' controls do, from no Tailwind variable, so it shows in a shadow root", async () => {
        render(<TroubleshootCards source={entries} />);

        const summary = row('The run has ended').querySelector('summary') as HTMLElement;
        const rules = await compileDocsCss(summary.className.split(/\s+/));

        // Only Tailwind's @property rules set these, and a shadow root does not register them.
        expect(rules.filter((rule) => /var\(\s*--tw-(?:outline-style|ring-[\w-]+)\s*\)/.test(rule.body)).map((rule) => rule.selector)).toEqual([]);
        expect(summary).toHaveClass(...FOCUS.ring.split(' '));
    });

    it('draws each border with a style and width of its own, so it shows in a shadow root', async () => {
        const readsTailwindBorderStyle = async (root: Element) => {
            const classes = [root, ...root.querySelectorAll('*')].flatMap((element) => (element.getAttribute('class') ?? '').split(/\s+/));
            const rules = await compileDocsCss([...new Set(classes)].filter(Boolean));

            return rules.filter((rule) => /var\(\s*--tw-border-style\s*\)/.test(rule.body)).map((rule) => rule.selector);
        };
        const { container, unmount } = render(<TroubleshootCards source={entries} />);

        expect(await readsTailwindBorderStyle(container)).toEqual([]);
        unmount();

        const plain = render(<TroubleshootCards source="symptom: only a symptom" />);

        expect(plain.container.querySelector('pre')).not.toBeNull();
        expect(await readsTailwindBorderStyle(plain.container)).toEqual([]);
    });

    it("lines an output line up in a cell of the terminal's fixed width", () => {
        render(<TroubleshootCards source={entries} />);

        const lead = screen.getByText('r-0003').parentElement?.querySelector('[aria-hidden="true"]') as HTMLElement;

        // The ⎿ may come from a fallback font wider than the code font, so the cell, not the text, sets the width.
        expect(lead.textContent).toBe('  ⎿  ');
        expect(lead).toHaveClass('w-[5ch]', 'flex-none');
    });

    it('opens and closes a row, which its summary says to screen readers itself', () => {
        render(<TroubleshootCards source={entries} />);

        const details = row('The run has ended');
        const summary = details.querySelector('summary') as HTMLElement;

        // A summary is a button whose details say whether it is open: aria-expanded would repeat it.
        expect(summary).not.toHaveAttribute('aria-expanded');

        details.open = true;
        fireEvent(details, new Event('toggle'));

        expect(details).toHaveAttribute('open');

        details.open = false;
        fireEvent(details, new Event('toggle'));

        expect(details).not.toHaveAttribute('open');
    });

    it('gives each row an id from its symptom, and opens the row a link names', () => {
        window.history.replaceState(null, '', '/#trouble-the-run-has-ended');

        render(<TroubleshootCards source={`${entries}\n\n${entries.split('\n\n')[1]}`} />);

        const rows = document.querySelectorAll('details');

        expect([...rows].map((details) => details.id)).toEqual([
            'trouble-loom-cannot-find-the-run',
            'trouble-the-run-has-ended',
            'trouble-the-run-has-ended-2',
        ]);
        expect(rows[1]).toHaveAttribute('open');
        expect(rows[2]).not.toHaveAttribute('open');

        act(() => {
            window.history.replaceState(null, '', '/#trouble-the-run-has-ended-2');
            window.dispatchEvent(new HashChangeEvent('hashchange'));
        });

        expect(rows[2]).toHaveAttribute('open');
    });

    it('gives no two rows the same id, when a symptom ends as the suffix of another row does', () => {
        const ended = entries.split('\n\n')[1];
        const endedTwo = ended.replace('symptom: The run has ended', 'symptom: The run has ended 2');

        render(<TroubleshootCards source={[ended, ended, endedTwo, endedTwo].join('\n\n')} />);

        const ids = [...document.querySelectorAll('details')].map((details) => details.id);

        expect(new Set(ids).size).toBe(4);
    });

    it('shows the fix, then the mistake and the right way in one terminal', () => {
        render(<TroubleshootCards source={entries} />);

        const details = row('Loom cannot find the run');

        expect(details.querySelector('p')).toHaveTextContent("Check the run id with loom status. Run Loom from the project's root.");

        // The mistake, a dashed rule, then the right way, each named for screen readers.
        expect([...terminalOf('Loom cannot find the run').children].map((line) => line.textContent?.trim())).toEqual([
            'Wrong:',
            '$ loom next r-0009',
            '✕ loom: there is no run r-0009 in this project',
            '',
            'Right:',
            '$ loom status',
            '✓ r-0001 · Fix the login redirect · loom/flows/default.yaml · waiting at build for 0s',
        ]);
    });

    it('tells a screen reader which lines are the mistake and which the right way, without the lead-in', () => {
        render(<TroubleshootCards source={entries} />);

        const heard = (symptom: string) => heardText(terminalOf(symptom)).replace(/\s+/g, ' ').trim();

        // The lines are blocks, which a screen reader reads apart; their text runs on here.
        expect(heard('Loom cannot find the run')).toMatch(/^Wrong: .*loom next r-0009.*there is no run r-0009.*Right: .*loom status.*waiting at build/);
        expect(heard('The run has ended')).toMatch(/Right: # start again.*loom start.*r-0003$/);
        expect(heard('The run has ended')).not.toContain('⎿');
    });

    it('draws its text at 4.5:1 and its marks at 3:1 on what they sit on', () => {
        render(<TroubleshootCards source={entries} />);

        const details = row('The run has ended');
        const terminal = terminalOf('The run has ended');
        const onTerminal = (name: string, colour: string): [string, string, string, string] => [
            name,
            colour,
            'docs-terminal',
            TERMINAL_BACKGROUND,
        ];
        const text = (element: Element) => colourOf(element.getAttribute('class') ?? '', 'text');

        expect(
            below(4.5, [
                ...onDocsBackgrounds('symptom', text(screen.getByText('The run has ended'))),
                ...onDocsBackgrounds('fix', text(details.querySelector('p') as HTMLElement)),
                onTerminal('terminal text', text(terminal)),
                onTerminal('comment', text(screen.getByText('# start again'))),
                onTerminal('output', text(screen.getByText('r-0003').parentElement as HTMLElement)),
                onTerminal('error', text(screen.getByText(/✕ loom: run r-0002 has ended/))),
            ]),
        ).toEqual([]);
        expect(
            below(3, [
                ...onDocsBackgrounds('open sign', text(details.querySelector('summary > span:last-child') as HTMLElement)),
                onTerminal('dashed rule', colourOf((details.querySelector('[class*="border-top-style:dashed"]') as HTMLElement).className, 'border')),
            ]),
        ).toEqual([]);
    });

    it("draws in the docs tokens, so a site's own --docs-* colours restyle it", () => {
        const { container } = render(<TroubleshootCards source={entries} />);

        const details = row('Loom cannot find the run');

        expect(container.firstElementChild).toHaveClass('border-docs-line');
        expect(details).toHaveClass('border-docs-line');
        expect(screen.getByText('Loom cannot find the run')).toHaveClass('text-docs-ink');
        expect(details.querySelector('p')).toHaveClass('text-docs-ink');
        expect(terminalOf('Loom cannot find the run')).toHaveClass('bg-docs-terminal');
        expect(container.innerHTML).not.toMatch(/#(?:e6e8eb|0f1115|0b1324|1e293b|22304a|9ca3af)/i);
    });

    it('shows a backtick with no partner in a fix as it is, and eats no character', () => {
        render(<TroubleshootCards source={entries.replace('fix: Start a new run in `.loom/runs`.', 'fix: `loom start a new run')} />);

        expect(row('The run has ended').querySelector('p')).toHaveTextContent('`loom start a new run');
    });

    it('draws the same rows on the server and in the page', async () => {
        const html = renderToString(<TroubleshootCards source={entries} />);
        const container = document.createElement('div');
        const errors: unknown[] = [];
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        expect(html).toContain('Loom cannot find the run');

        container.innerHTML = html;
        document.body.append(container);

        const root = await act(async () =>
            hydrateRoot(container, <TroubleshootCards source={entries} />, {
                onRecoverableError: (error) => errors.push(error),
            }),
        );

        try {
            expect(errors).toEqual([]);
            expect(consoleError).not.toHaveBeenCalled();
            expect(container.querySelector('details')).toHaveAttribute('open');
        } finally {
            act(() => root.unmount());
            container.remove();
        }
    });

    it('colours an error, a success, a comment and output', () => {
        render(<TroubleshootCards source={entries} />);

        expect(screen.getByText(/✕ loom: there is no run r-0009/)).toHaveClass('text-[#fb7185]');
        expect(screen.getByText(/✓ r-0001 · Fix the login redirect/)).toHaveClass('text-[#86efac]');
        // #4 raised the terminal's comment colour to 4.5:1.
        expect(screen.getByText('# start again')).toHaveClass('italic', 'text-[#7c8aa0]');
        expect(screen.getByText('r-0003').parentElement).toHaveTextContent('⎿ r-0003');
    });

    it("draws a fix's code quiet without a CLI", () => {
        render(<TroubleshootCards source={entries} />);

        expect(screen.getByText('loom status', { selector: 'code' })).toHaveClass('bg-[#f1f2f4]');
    });

    it("colours a fix's code that starts with the CLI's name as a command", () => {
        render(<TroubleshootCards source={entries} cli={loom} />);

        const command = screen.getByText('status', { selector: 'code span' }).closest('code') as HTMLElement;

        expect(command).toHaveClass('!bg-docs-terminal');
        expect(command).toHaveTextContent('loom status');
        // Other code stays quiet.
        expect(screen.getByText('.loom/runs', { selector: 'code' })).toHaveClass('bg-[#f1f2f4]');
    });

    it("takes the CLI from the nearest ShellCliProvider", () => {
        render(
            <ShellCliProvider cli={loom}>
                <TroubleshootCards source={entries} />
            </ShellCliProvider>,
        );

        expect(screen.getByText('status', { selector: 'code span' }).closest('code')).toHaveClass('!bg-docs-terminal');
    });

    it('takes entries the host read itself', () => {
        render(<TroubleshootCards entries={parseTroubleshoot(entries)!} />);

        expect(row('The run has ended')).toBeInTheDocument();
    });

    it('shows a source that does not parse as plain text', () => {
        const source = 'symptom: The run has ended\nmessage: run <run> has ended: <outcome>';
        const { container } = render(<TroubleshootCards source={source} />);

        expect(container.querySelector('details')).toBeNull();
        expect(container.querySelector('pre')?.textContent).toBe(source);
    });
});
