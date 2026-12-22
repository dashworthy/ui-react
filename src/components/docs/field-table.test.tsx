import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';

import { FieldTable } from './field-table';
import type { FieldTableNested, FieldTableRow } from './field-table';

const head = ['Field', 'Required', 'Meaning'];
const fields: [string, string, ReactNode][] = [
    ['type', 'no', <><code>agent</code>, the default.</>],
    ['worker', 'yes', <>A name under <code>workers</code>.</>],
    ['prompt', 'yes', 'The instructions.'],
    ['to', 'yes', <>Where the run goes next. See <a href="#routes">Routes</a>.</>],
    ['gates', 'no', 'The gates, by name.'],
    ['maxVisits', 'no', 'How many times a run can enter the stage.'],
    ['cwd', 'no', 'The folder that the stage works in.'],
    ['records', 'no', 'The values that the stage records.'],
];
const routes: FieldTableNested = {
    section: 'routes',
    title: 'Routes',
    head: ['Field', 'Required', 'Meaning'],
    rows: [
        { cells: [<code>stage</code>, 'yes', 'The stage to go to.'], id: 'routes-stage' },
        { cells: [<code>when</code>, 'no', 'A condition.'], id: 'routes-when' },
    ],
};
const rows: FieldTableRow[] = fields.map(([name, required, meaning]) => ({
    cells: [<code>{name}</code>, required, meaning],
    id: `agent-stages-${name.toLowerCase()}`,
    nested: name === 'to' ? routes : null,
}));
const ids = rows.map((row) => row.id);

/** The anchors of the rows the filter shows. */
const names = () =>
    [...document.querySelectorAll<HTMLTableRowElement>('tbody > tr[id]:not([hidden])')].map((tr) => tr.id);

describe('FieldTable', () => {
    beforeEach(() => {
        render(<FieldTable head={head} rows={rows} />);
    });

    it('gives each row its anchor, and drops the Required column for a badge', () => {
        expect(names()).toEqual(ids);
        expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Field', 'Meaning']);
        expect(document.getElementById('agent-stages-worker')).toHaveTextContent('Required');
        expect(document.getElementById('agent-stages-type')).not.toHaveTextContent('Required');
        expect(screen.getByRole('link', { name: 'Link to worker' })).toHaveAttribute('href', '#agent-stages-worker');
    });

    it('shows only the required fields, and all again', async () => {
        await userEvent.click(screen.getByRole('button', { name: 'Required' }));

        expect(names()).toEqual(['agent-stages-worker', 'agent-stages-prompt', 'agent-stages-to']);
        expect(screen.getByText('3 of 8')).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'All' }));

        expect(names()).toHaveLength(8);
    });

    it("filters by text, a long table only, reading each row's text from the page", () => {
        const input = screen.getByRole('searchbox', { name: 'Filter the fields' });

        expect(input).toHaveAttribute('placeholder', 'Filter 8 fields');

        fireEvent.change(input, { target: { value: 'stage' } });

        expect(names()).toEqual(['agent-stages-maxvisits', 'agent-stages-cwd', 'agent-stages-records']);

        fireEvent.change(input, { target: { value: 'workers name' } });

        expect(names()).toEqual(['agent-stages-worker']);
    });

    it('keeps a hidden row in the page, for its anchor', () => {
        fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'stage' } });

        expect(document.getElementById('agent-stages-worker')).toHaveAttribute('hidden');
    });

    it('says when no field matches', () => {
        fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing like this' } });

        expect(names()).toEqual([]);
        expect(screen.getByText('No field matches.')).toBeInTheDocument();
    });

    it('opens the table a row links to, in place', async () => {
        const open = screen.getByRole('button', { name: 'Show the fields of Routes' });

        expect(open).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByText('The stage to go to.')).toBeNull();

        await userEvent.click(open);

        expect(open).toHaveAttribute('aria-expanded', 'true');
        expect(open).toHaveTextContent('Hide the fields of Routes');
        expect(screen.getByText('The stage to go to.')).toBeInTheDocument();

        const panel = document.getElementById(open.getAttribute('aria-controls')!)!;

        expect(panel).toHaveTextContent('Go to the section');
        expect(panel.querySelector('a[href="#routes"]')).not.toBeNull();
        // A nested table's rows have no anchors.
        expect(document.getElementById('routes-stage')).toBeNull();
    });

    it("does not match a row on an open table's text", async () => {
        await userEvent.click(screen.getByRole('button', { name: 'Show the fields of Routes' }));

        act(() => {
            fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'condition' } });
        });

        expect(names()).toEqual([]);
    });
});

describe('FieldTable, short', () => {
    it('has no filter on a short table, and keeps the Required toggle', () => {
        render(<FieldTable head={head} rows={rows.slice(0, 3)} />);

        expect(screen.queryByRole('searchbox')).toBeNull();
        expect(screen.getByRole('button', { name: 'Required' })).toBeInTheDocument();
    });

    it('shows a default under the field, and no toggle without a required field', () => {
        render(
            <FieldTable
                head={['Setting', 'Default', 'What it does']}
                rows={[
                    { cells: [<code>stale</code>, <code>24h</code>, 'How long a run can wait.'] },
                    { cells: [<code>imports</code>, 'none', 'The packs that the flows can use.'] },
                ]}
            />,
        );

        expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Setting', 'What it does']);
        expect(screen.getAllByRole('row')[1]).toHaveTextContent('Default 24h');
        expect(screen.getAllByRole('row')[2]).not.toHaveTextContent('Default');
        expect(screen.queryByRole('group', { name: 'Show' })).toBeNull();
    });
});
