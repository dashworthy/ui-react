import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { VersionCompare } from './version-compare';
import type { VersionCompareProps } from './version-compare';

const versions = [2, 1].map((value) => ({ value, label: `Version ${value}` }));
const one = 'title: triage\nAsk for the logs.\nKeep it short.\n';
const two = 'title: triage\nAsk for the logs first.\nKeep it short.\nName the owner.\n';

function renderCompare(props: Partial<VersionCompareProps> = {}) {
    const handlers = { onFromChange: vi.fn(), onToChange: vi.fn(), onModeChange: vi.fn() };

    render(
        <VersionCompare
            fromOptions={[...versions, { value: 0, label: 'Empty' }]}
            toOptions={versions}
            from={1}
            to={2}
            oldText={one}
            newText={two}
            mode="unified"
            {...handlers}
            {...props}
        />,
    );

    return handlers;
}

/** Each body row's kind and text. */
const rows = () => [...document.querySelectorAll('tbody tr')].map((row) => `${row.getAttribute('data-kind') ?? ''} ${row.textContent}`);

describe('VersionCompare', () => {
    it('names its region by the two versions, and its header holds the selects, the counts and the layout buttons', () => {
        renderCompare();

        const region = screen.getByRole('region', { name: 'Changes from Version 1 to Version 2' });

        expect(within(region).getByRole('combobox', { name: 'Compare from' })).toHaveValue('1');
        expect(within(region).getByRole('combobox', { name: 'Compare to' })).toHaveValue('2');
        expect(within(region).getByText('+2 −1')).toHaveAttribute('aria-hidden', 'true');
        expect(within(region).getByText('2 added, 1 removed')).toHaveClass('sr-only');
        expect(within(within(region).getByRole('group', { name: 'Layout' })).getAllByRole('button').map((button) => button.textContent)).toEqual(['Unified', 'Side by side']);
    });

    it('draws every line, with no unchanged run folded, and marks the changed words', () => {
        renderCompare({ oldText: `${'same\n'.repeat(12)}${one}`, newText: `${'same\n'.repeat(12)}${two}` });

        expect(rows()).toHaveLength(17);
        expect(screen.getByText('first')).toHaveClass('underline', 'bg-diff-added-word');
    });

    it('names its hidden columns and line kinds for a screen reader, unified', () => {
        renderCompare();

        expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Old line', 'New line', 'Change', 'Code']);
        expect(rows()).toEqual([
            'equal 11title: triage',
            'removed 2−removedAsk for the logs.',
            'added 2+addedAsk for the logs first.',
            'equal 33Keep it short.',
            'added 4+addedName the owner.',
        ]);
    });

    it('sets a removed line beside the line that replaced it, side by side, and an added line beside an empty cell', () => {
        renderCompare({ mode: 'split' });

        expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Old line', 'Change', 'Old', 'New line', 'Change', 'New']);
        expect(rows()).toEqual([
            ' 1title: triage1title: triage',
            ' 2−removedAsk for the logs.2+addedAsk for the logs first.',
            ' 3Keep it short.3Keep it short.',
            ' 4+addedName the owner.',
        ]);
        expect(screen.getByRole('button', { name: 'Side by side' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: 'Unified' })).toHaveAttribute('aria-pressed', 'false');
    });

    it('tells the host each pick, and leaves From, To and the layout to it', async () => {
        const user = userEvent.setup();
        const { onFromChange, onToChange, onModeChange } = renderCompare();

        await user.selectOptions(screen.getByRole('combobox', { name: 'Compare from' }), 'Empty');
        await user.selectOptions(screen.getByRole('combobox', { name: 'Compare to' }), 'Version 1');
        await user.click(screen.getByRole('button', { name: 'Side by side' }));

        expect(onFromChange).toHaveBeenCalledWith(0);
        expect(onToChange).toHaveBeenCalledWith(1);
        expect(onModeChange).toHaveBeenCalledWith('split');
        expect(screen.getByRole('combobox', { name: 'Compare from' })).toHaveValue('1');
        expect(screen.getByRole('button', { name: 'Unified' })).toHaveAttribute('aria-pressed', 'true');
    });

    it('says when From and To are one version, or two versions hold the same text', () => {
        const { unmount } = render(
            <VersionCompare fromOptions={versions} toOptions={versions} from={2} to={2} oldText={two} newText={two} mode="unified" onFromChange={() => {}} onToChange={() => {}} onModeChange={() => {}} />,
        );

        expect(screen.getByText('No changes: these are the same version.')).toBeInTheDocument();
        expect(document.querySelector('table')).toBeNull();
        unmount();

        renderCompare({ oldText: two });
        expect(screen.getByText('No changes.')).toBeInTheDocument();
    });

    it("marks each hidden character with its code in its place, and names the version that holds them once, the app's own words in place of the English", () => {
        renderCompare({
            newText: two.replace('first', 'first\u202Etxt.exe\u200B'),
            labels: { holdsHidden: (version) => `${version} holds hidden characters. A new version can't keep them.` },
        });

        expect(screen.getByRole('note')).toHaveTextContent("Version 2 holds hidden characters. A new version can't keep them.");
        expect([...document.querySelectorAll('[data-hidden-character]')].map((marker) => marker.getAttribute('title'))).toEqual([
            'Hidden character U+202E',
            'Hidden character U+200B',
        ]);
        expect(document.querySelector('table')?.textContent).not.toMatch(/[\u202E\u200B]/u);
    });

    it('takes each word it is given and keeps the English for each left out or undefined', () => {
        renderCompare({ labels: { from: 'Comparer depuis', unified: undefined, changes: (added, removed) => `${added} ajoutées, ${removed} supprimées` } });

        expect(screen.getByRole('combobox', { name: 'Comparer depuis' })).toBeInTheDocument();
        expect(screen.getByRole('combobox', { name: 'Compare to' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Unified' })).toBeInTheDocument();
        expect(screen.getByText('2 ajoutées, 1 supprimées')).toBeInTheDocument();
    });
});
