import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import type {
    GridDataResponse,
    GridRequestBody,
    GridRow,
    GridSchema,
} from '../../lib/grid/types';
import { SAMPLE_PEOPLE } from '../../sample-people';
import { renderWithAdapter, testAdapter } from '../../test-support';
import { ManagedDataGrid } from './managed-data-grid';
import type { ManagedDataGridHandle } from './managed-data-grid';

const DATA_URL = '/grids/people/data';
const SCHEMA_URL = '/grids/people/schema';

const column = (
    field: string,
    header: string,
    type: GridSchema['columns'][number]['type'],
): GridSchema['columns'][number] => ({
    field,
    header,
    type,
    pin: 'none',
    is_row_key: field === 'column_id',
    is_sortable: true,
    is_filterable: false,
    is_hidden: false,
    meta: {},
});

const schema: GridSchema = {
    visualization_key: 'grids.people',
    columns: [
        column('column_id', 'Id', 'number'),
        column('column_name', 'Name', 'text'),
        column('column_created_at', 'Created At', 'datetime'),
    ],
    floating_filters: [],
    default_sorts: [],
};

/** One page of the paginator JSON the data endpoint answers. */
function page(
    rows: GridRow[],
    overrides: Partial<GridDataResponse> = {},
): GridDataResponse {
    return {
        data: rows,
        current_page: 1,
        per_page: 50,
        total: rows.length,
        last_page: 1,
        from: rows.length ? 1 : null,
        to: rows.length || null,
        ...overrides,
    };
}

const ada = { column_id: 1, column_name: 'Ada', column_created_at: null };
/** The name `ada`'s row has once the server renames it. */
const renamed = SAMPLE_PEOPLE[0];

/**
 * A grid whose requests go through a recording test adapter: the schema url
 * answers the schema (with `schemaPending`, only once `answerSchema` is
 * called), and the data url answers whatever `answerWith` last set (one page
 * holding Ada to begin with).
 */
function renderGrid({
    schemaUrlOnly = false,
    selectable = false,
    timezone = 'UTC',
    answer: firstAnswer = () => page([ada]),
    schemaPending = false,
}: {
    schemaUrlOnly?: boolean;
    schemaPending?: boolean;
    selectable?: boolean;
    timezone?: string;
    answer?: (body: GridRequestBody) => GridDataResponse;
} = {}) {
    let answer = firstAnswer;
    let answerSchema = () => {};
    const pendingSchema = new Promise<{ status: 'ok'; data: GridSchema }>(
        (resolve) => {
            answerSchema = () => resolve({ status: 'ok', data: schema });
        },
    );
    const adapter = testAdapter({
        timezone,
        request: (route, body) =>
            route.url === SCHEMA_URL && schemaPending
                ? pendingSchema
                : Promise.resolve(
                      route.url === SCHEMA_URL
                          ? { status: 'ok', data: schema }
                          : { status: 'ok', data: answer(body as GridRequestBody) },
                  ),
    });
    const ref = createRef<ManagedDataGridHandle>();

    renderWithAdapter(
        schemaUrlOnly ? (
            <ManagedDataGrid
                ref={ref}
                schemaUrl={SCHEMA_URL}
                dataUrl={DATA_URL}
                selectable={selectable}
            />
        ) : (
            <ManagedDataGrid
                ref={ref}
                schema={schema}
                dataUrl={DATA_URL}
                selectable={selectable}
            />
        ),
        adapter,
    );

    const dataBodies = () =>
        adapter.request.mock.calls
            .filter(([route]) => route.url === DATA_URL)
            .map(([, body]) => body as GridRequestBody);

    return {
        ref,
        dataBodies,
        answerWith: (next: (body: GridRequestBody) => GridDataResponse) => {
            answer = next;
        },
        answerSchema,
    };
}

/** Calls the handle's refetch and waits for it to settle. */
async function refetch(ref: React.RefObject<ManagedDataGridHandle | null>) {
    expect(ref.current?.refetch).toBeTypeOf('function');

    await act(async () => {
        await ref.current!.refetch();
    });
}

describe('ManagedDataGrid refetch', () => {
    it('reloads its rows through the ref', async () => {
        const grid = renderGrid();

        expect(await screen.findByText('Ada')).toBeInTheDocument();
        grid.answerWith(() =>
            page([{ ...ada, column_name: renamed }]),
        );

        await refetch(grid.ref);

        expect(screen.getByText(renamed)).toBeInTheDocument();
    });

    it('repeats the current request when it reloads', async () => {
        const grid = renderGrid();

        grid.answerWith((body) =>
            page([{ ...ada, column_name: `Ada ${body.page}` }], {
                current_page: body.page,
                last_page: 3,
                total: 150,
            }),
        );
        await screen.findByText('Ada');
        await userEvent.click(screen.getByRole('button', { name: /^Name/ }));
        await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
        await screen.findByText('Ada 2');
        const before = grid.dataBodies();

        await refetch(grid.ref);

        expect(grid.dataBodies()).toHaveLength(before.length + 1);
        expect(grid.dataBodies().at(-1)).toEqual(before.at(-1));
        expect(before.at(-1)).toMatchObject({
            page: 2,
            sorts: [{ field: 'column_name' }],
        });
    });

    it('keeps the selection when it reloads', async () => {
        const grid = renderGrid({ selectable: true });

        await screen.findByText('Ada');
        await userEvent.click(screen.getByRole('checkbox', { name: 'Select row' }));
        expect(screen.getByText('1 selected')).toBeInTheDocument();
        grid.answerWith(() =>
            page([{ ...ada, column_name: renamed }]),
        );

        await refetch(grid.ref);

        expect(screen.getByText(renamed)).toBeInTheDocument();
        expect(screen.getByText('1 selected')).toBeInTheDocument();
    });

    it('moves to the last page when the page is past it', async () => {
        const grid = renderGrid({
            answer: (body) =>
                page([{ ...ada, column_name: `Ada ${body.page}` }], {
                    current_page: body.page,
                    last_page: 2,
                    total: 51,
                }),
        });

        await screen.findByText('Ada 1');
        await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
        await screen.findByText('Ada 2');
        // The only row on page 2 was deleted: page 2 is now past the last page.
        grid.answerWith((body) =>
            body.page === 1
                ? page([ada], { last_page: 1, total: 50 })
                : page([], { current_page: body.page, last_page: 1, total: 50 }),
        );

        await refetch(grid.ref);

        await waitFor(() => expect(grid.dataBodies().at(-1)?.page).toBe(1));
        expect(await screen.findByText('Ada')).toBeInTheDocument();
    });

    it('settles once the new rows are on screen', async () => {
        const grid = renderGrid();

        await screen.findByText('Ada');
        grid.answerWith(() =>
            page([{ ...ada, column_name: renamed }]),
        );
        let shownWhenSettled = false;

        await act(async () => {
            await grid.ref.current!.refetch();
            shownWhenSettled = screen.queryByText(renamed) !== null;
        });

        expect(shownWhenSettled).toBe(true);
    });

    it('keeps one handle, which reloads the current request', async () => {
        const grid = renderGrid({
            answer: (body) =>
                page([{ ...ada, column_name: `Ada ${body.page}` }], {
                    current_page: body.page,
                    last_page: 3,
                    total: 150,
                }),
        });

        await screen.findByText('Ada 1');
        const handle = grid.ref.current;
        await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
        await screen.findByText('Ada 2');

        await act(async () => {
            await handle!.refetch();
        });

        expect(grid.ref.current).toBe(handle);
        expect(grid.dataBodies().map((body) => body.page)).toEqual([1, 2, 2]);
        expect(screen.getByText('Ada 2')).toBeInTheDocument();
    });

    it('stays on the first page when the server counts no pages', async () => {
        const grid = renderGrid({
            answer: () => page([], { last_page: 0, total: 0 }),
        });

        await waitFor(() => expect(grid.dataBodies()).toHaveLength(1));
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        expect(grid.dataBodies().map((body) => body.page)).toEqual([1]);
    });

    it('reloads a grid that fetched its own schema', async () => {
        const grid = renderGrid({ schemaUrlOnly: true });

        expect(await screen.findByText('Ada')).toBeInTheDocument();
        grid.answerWith(() =>
            page([{ ...ada, column_name: renamed }]),
        );

        await refetch(grid.ref);

        expect(screen.getByText(renamed)).toBeInTheDocument();
    });

    it('settles without a request before its schema arrives', async () => {
        const grid = renderGrid({ schemaUrlOnly: true, schemaPending: true });

        await refetch(grid.ref);

        expect(grid.dataBodies()).toEqual([]);
    });

    it("shows datetime cells in the adapter's timezone", async () => {
        renderGrid({
            timezone: 'Europe/London',
            answer: () =>
                page([{ ...ada, column_created_at: '2026-07-01 13:30:00' }]),
        });

        expect(await screen.findByText('Jul 1, 2026, 2:30 PM')).toBeInTheDocument();
    });
});

const bo = { column_id: 2, column_name: 'Bo', column_created_at: null };

/** Calls the handle's deselect with the given rows. */
function deselect(
    ref: React.RefObject<ManagedDataGridHandle | null>,
    rows: GridRow[],
) {
    expect(ref.current?.deselect).toBeTypeOf('function');

    act(() => ref.current!.deselect(rows));
}

/** The "Select row" checkbox in the table row that shows the name. */
function rowCheckbox(name: string) {
    const row = screen.getByText(name).closest('tr');

    expect(row).not.toBeNull();

    return within(row!).getByRole('checkbox', { name: 'Select row' });
}

describe('ManagedDataGrid deselect', () => {
    it('drops the rows it is given from the selection, matched by the row key', async () => {
        const grid = renderGrid({
            selectable: true,
            answer: () => page([ada, bo]),
        });

        await screen.findByText('Ada');
        await userEvent.click(rowCheckbox('Ada'));
        await userEvent.click(rowCheckbox('Bo'));
        expect(screen.getByText('2 selected')).toBeInTheDocument();

        deselect(grid.ref, [{ ...ada, column_name: 'Ada (as the host kept her)' }]);

        expect(screen.getByText('1 selected')).toBeInTheDocument();
        expect(rowCheckbox('Ada')).not.toBeChecked();
        expect(rowCheckbox('Bo')).toBeChecked();
    });

    it('drops a row selected on an earlier page, and since deleted, from the selection', async () => {
        const grid = renderGrid({
            selectable: true,
            answer: (body) =>
                page([body.page === 1 ? ada : bo], {
                    current_page: body.page,
                    last_page: 2,
                    total: 51,
                }),
        });

        await screen.findByText('Ada');
        await userEvent.click(rowCheckbox('Ada'));
        await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
        await screen.findByText('Bo');
        expect(screen.getByText('1 selected')).toBeInTheDocument();
        // Ada is deleted: the host drops her and reloads.
        grid.answerWith(() => page([bo]));

        deselect(grid.ref, [ada]);
        await refetch(grid.ref);

        expect(screen.queryByText(/selected$/)).not.toBeInTheDocument();
    });

    it('ignores rows that are not selected', async () => {
        const grid = renderGrid({
            selectable: true,
            answer: () => page([ada, bo]),
        });

        await screen.findByText('Ada');
        await userEvent.click(rowCheckbox('Ada'));

        deselect(grid.ref, [bo, { ...bo, column_id: 99 }]);

        expect(screen.getByText('1 selected')).toBeInTheDocument();
        expect(rowCheckbox('Ada')).toBeChecked();
    });

    it('keeps one handle, which deselects from the selection the grid holds now', async () => {
        const grid = renderGrid({
            selectable: true,
            answer: () => page([ada, bo]),
        });

        await screen.findByText('Ada');
        const handle = grid.ref.current;
        await userEvent.click(rowCheckbox('Ada'));
        await userEvent.click(rowCheckbox('Bo'));

        act(() => handle!.deselect([bo]));

        expect(grid.ref.current).toBe(handle);
        expect(screen.getByText('1 selected')).toBeInTheDocument();
        expect(rowCheckbox('Ada')).toBeChecked();
    });

    it('deselects in a grid that fetched its own schema', async () => {
        const grid = renderGrid({
            schemaUrlOnly: true,
            selectable: true,
            answer: () => page([ada, bo]),
        });

        await screen.findByText('Ada');
        await userEvent.click(rowCheckbox('Ada'));

        deselect(grid.ref, [ada]);

        expect(screen.queryByText(/selected$/)).not.toBeInTheDocument();
    });

    it('does nothing before its schema arrives, and keeps nothing to do later', async () => {
        const grid = renderGrid({
            schemaUrlOnly: true,
            schemaPending: true,
            selectable: true,
            answer: () => page([ada, bo]),
        });

        deselect(grid.ref, [ada]);
        await act(async () => grid.answerSchema());
        await screen.findByText('Ada');
        await userEvent.click(rowCheckbox('Ada'));

        expect(screen.getByText('1 selected')).toBeInTheDocument();
        expect(rowCheckbox('Ada')).toBeChecked();
    });
});
