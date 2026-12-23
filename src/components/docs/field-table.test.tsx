import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';

import { stylesheetFor, winner } from '../../lib/docs/cascade';
import { serverThenHydrate } from '../../lib/docs/server-render';
import { below, DOCS_BACKGROUNDS, docsColor, focusRingFaults } from '../../test-contrast';
import type { ContrastPair } from '../../test-contrast';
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

describe('FieldTable, as the rows change', () => {
    it("keeps a row's open table with the row, not with its place", async () => {
        const { rerender } = render(<FieldTable head={head} rows={rows} />);

        await userEvent.click(screen.getByRole('button', { name: 'Show the fields of Routes' }));

        // records moves to the top, so `to` is the fifth row, not the fourth.
        rerender(<FieldTable head={head} rows={[rows[7]!, ...rows.slice(0, 7)]} />);

        expect(screen.getByRole('button', { name: 'Hide the fields of Routes' })).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByText('The stage to go to.')).toBeInTheDocument();
    });

    it('opens a row whose id is a name every object has, such as constructor, only when asked', async () => {
        render(
            <FieldTable
                head={head}
                rows={[{ cells: [<code>constructor</code>, 'no', 'A field.'], id: 'constructor', nested: routes }]}
            />,
        );

        expect(screen.getByRole('button', { name: 'Show the fields of Routes' })).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByText('The stage to go to.')).toBeNull();
    });
});

describe('FieldTable, for a screen reader', () => {
    it('has its live count in the page before any filter, so the first count is read', async () => {
        render(<FieldTable head={head} rows={rows} />);

        const region = document.querySelector('[aria-live="polite"]');

        expect(region).not.toBeNull();
        expect(region).toBeEmptyDOMElement();

        await userEvent.click(screen.getByRole('button', { name: 'Required' }));

        expect(document.querySelector('[aria-live="polite"]')).toBe(region);
        expect(region).toHaveTextContent('3 of 8');
    });
});

describe('FieldTable, drawn', () => {
    /** The table with the Required toggle pressed, and its parts. */
    async function drawn() {
        render(<FieldTable head={head} rows={rows} />);
        await userEvent.click(screen.getByRole('button', { name: 'Required' }));

        return {
            input: screen.getByRole('searchbox'),
            required: screen.getByRole('button', { name: 'Required' }),
            all: screen.getByRole('button', { name: 'All' }),
            row: document.getElementById('agent-stages-worker')!,
        };
    }

    // A row's text is also drawn on the highlight a row gets when the address names it.
    const rowBackgrounds = [...DOCS_BACKGROUNDS, '[#fffbeb]'];

    it('keeps its text at 4.5:1, its placeholder too, as it is the only visible label', async () => {
        const { input, required, all, row } = await drawn();
        const accent = [docsColor(required.className, 'bg')];
        const text: ContrastPair[] = [
            ['placeholder', docsColor(input.className, 'placeholder:text')],
            ['typed filter', docsColor(input.className, 'text')],
            ['count', docsColor(screen.getByText('3 of 8').className, 'text')],
            ['toggle', docsColor(all.className, 'text')],
            ['pressed toggle', docsColor(required.className, 'text'), accent],
            ['heading', docsColor(screen.getAllByRole('columnheader')[0]!.className, 'text')],
            ['field', docsColor(within(row).getByText('worker').closest('span')!.className, 'text'), rowBackgrounds],
            ['meaning', docsColor(row.querySelectorAll('td')[1]!.className, 'text'), rowBackgrounds],
            ['badge', docsColor(within(row).getByText('Required').className, 'text'), rowBackgrounds],
            [
                'Show the fields',
                docsColor(screen.getByRole('button', { name: /the fields of Routes/ }).className, 'text'),
                rowBackgrounds,
            ],
        ];

        expect(below(4.5, text)).toEqual([]);
    });

    it('keeps its link icon, field edge, pressed toggle and focus ring at 3:1', async () => {
        const { input, required } = await drawn();
        const icon = screen.getByRole('link', { name: 'Link to worker' });
        // With no ring colour of its own, the field draws no ring: count it as white.
        const ring = (element: HTMLElement) => {
            try {
                return docsColor(element.className, 'focus-visible:outline');
            } catch {
                return 'white';
            }
        };

        expect(
            below(3, [
                ['link icon', docsColor(icon.className, 'text'), rowBackgrounds],
                ['field edge', docsColor(input.className, 'border')],
                ['pressed toggle', docsColor(required.className, 'bg'), ['docs-surface']],
                ['focus ring', ring(input)],
            ]),
        ).toEqual([]);
    });

    it('keeps a default under the field at 4.5:1', () => {
        render(<FieldTable head={['Setting', 'Default', 'What it does']} rows={[{ cells: [<code>stale</code>, <code>24h</code>, 'How long.'] }]} />);

        expect(below(4.5, [['default', docsColor(screen.getByText('Default').closest('div')!.className, 'text')]])).toEqual([]);
    });

    it('draws the docs focus ring on each of its own controls', async () => {
        const { container } = render(<FieldTable head={head} rows={rows} />);

        await userEvent.click(screen.getByRole('button', { name: 'Show the fields of Routes' }));

        // A link in a cell is the page's content, drawn as the article draws a link.
        expect(focusRingFaults(container, '[data-cell] a')).toEqual([]);
    });

    it('draws every border with a style of its own, so it shows in a shadow root too', async () => {
        const { container } = render(<FieldTable head={head} rows={rows} />);

        await userEvent.click(screen.getByRole('button', { name: 'Show the fields of Routes' }));

        // Tailwind's `border`, `border-b` and `border-l-2` read --tw-border-style, which only an @property rule
        // sets, and a shadow root registers none. (A phone's borders, in @media, are docs-css.test.ts's to check.)
        const sheet = await stylesheetFor(container);
        const faults = [container, ...container.querySelectorAll('*')].flatMap((element) =>
            ['top', 'right', 'bottom', 'left']
                .map((side) => winner(element, [`border-${side}-style`, 'border-style'], sheet))
                .filter((found) => found?.value.includes('--tw-border-style'))
                .map((found) => `<${element.tagName.toLowerCase()}> ${found!.selector}`),
        );

        expect([...new Set(faults)]).toEqual([]);
    });

    it('underlines a link in a cell', async () => {
        const { container } = render(<FieldTable head={head} rows={rows} />);
        const link = within(document.getElementById('agent-stages-to')!).getByRole('link', { name: 'Routes' });

        expect(winner(link, ['text-decoration-line', 'text-decoration'], await stylesheetFor(container))?.value).toBe('underline');
    });

    it('keeps the width of its columns as a nested table opens', async () => {
        const { container } = render(<FieldTable head={head} rows={rows} />);
        const open = screen.getByRole('button', { name: 'Show the fields of Routes' });

        await userEvent.click(open);

        // jsdom draws nothing, so the test reads the CSS a browser would lay the table out by. The open
        // table spans every column; in a table that sizes its columns by their content, what such a cell
        // holds widens them, so it must ask for no width of its own: width 0, and at least the row's width.
        const nested = document.getElementById(open.getAttribute('aria-controls')!)!.querySelector('td')!.firstElementChild!;
        const sheet = await stylesheetFor(container);

        expect(winner(nested, ['width'], sheet)?.value).toBe('0');
        expect(winner(nested, ['min-width'], sheet)?.value).toBe('100%');
    });

    it("keeps its code chips in an article, whose own table code is bare", async () => {
        const { container } = render(
            <article className="prose docs-prose">
                <FieldTable head={head} rows={rows.slice(0, 3)} />
            </article>,
        );
        const code = container.querySelector('td code')!;
        const sheet = await stylesheetFor(container);

        expect(winner(code, ['background-color', 'background'], sheet)?.value).toBe('#f1f2f4');
        expect(winner(code, ['padding-inline', 'padding'], sheet)?.value).toBe('2px');
    });

    it('hydrates the HTML the server drew, with no mismatch', async () => {
        const { errors, recovered, container } = await serverThenHydrate(<FieldTable head={head} rows={rows} />);

        expect(errors).toEqual([]);
        expect(recovered).toEqual([]);
        expect(container.querySelectorAll('tbody > tr[id]')).toHaveLength(8);
        container.remove();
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
