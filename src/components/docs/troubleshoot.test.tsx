import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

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

describe('TroubleshootCards', () => {
    it('draws a row for each symptom, the first open', () => {
        render(<TroubleshootCards source={entries} />);

        expect(row('Loom cannot find the run')).toHaveAttribute('open');
        expect(row('The run has ended')).not.toHaveAttribute('open');
    });

    it('gives each row its exact message, as its title and for screen readers', () => {
        render(<TroubleshootCards source={entries} />);

        const summary = row('The run has ended').querySelector('summary') as HTMLElement;

        expect(summary).toHaveAttribute('title', 'run <run> has ended: <outcome>');
        expect(within(summary).getByText('run <run> has ended: <outcome>')).toHaveClass('sr-only');
        expect(summary).toHaveClass('focus-visible:outline-2', 'focus-visible:outline-docs-accent');
    });

    it('opens and closes a row, and says whether it is open', () => {
        render(<TroubleshootCards source={entries} />);

        const details = row('The run has ended');
        const summary = details.querySelector('summary') as HTMLElement;

        expect(summary).toHaveAttribute('aria-expanded', 'false');

        details.open = true;
        fireEvent(details, new Event('toggle'));

        expect(summary).toHaveAttribute('aria-expanded', 'true');

        details.open = false;
        fireEvent(details, new Event('toggle'));

        expect(summary).toHaveAttribute('aria-expanded', 'false');
    });

    it('shows the fix, then the mistake and the right way in one terminal', () => {
        render(<TroubleshootCards source={entries} />);

        const details = row('Loom cannot find the run');

        expect(details.querySelector('p')).toHaveTextContent("Check the run id with loom status. Run Loom from the project's root.");

        // The mistake, a dashed rule, then the right way.
        const terminal = (details.querySelector('.border-dashed') as HTMLElement).parentElement as HTMLElement;

        expect([...terminal.children].map((line) => line.textContent?.trim())).toEqual([
            '$ loom next r-0009',
            '✕ loom: there is no run r-0009 in this project',
            '',
            '$ loom status',
            '✓ r-0001 · Fix the login redirect · loom/flows/default.yaml · waiting at build for 0s',
        ]);
    });

    it('colours an error, a success, a comment and output', () => {
        render(<TroubleshootCards source={entries} />);

        expect(screen.getByText(/✕ loom: there is no run r-0009/)).toHaveClass('text-[#fb7185]');
        expect(screen.getByText(/✓ r-0001 · Fix the login redirect/)).toHaveClass('text-[#86efac]');
        // #4 raised the terminal's comment colour to 4.5:1.
        expect(screen.getByText('# start again')).toHaveClass('italic', 'text-[#7c8aa0]');
        expect(screen.getByText('r-0003')).toHaveTextContent('⎿ r-0003');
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
