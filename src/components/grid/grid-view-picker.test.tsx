import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DatagridView } from '../../lib/grid/datagrid-views';
import type { GridViews } from '../../lib/grid/use-grid-views';
import type { NameResult } from '../../adapter';
import { renderWithTooltips } from '../../test-support';
import { TooltipProvider } from '../tooltip';
import { GridViewPicker } from './grid-view-picker';

function view(overrides: Partial<DatagridView>): DatagridView {
    return {
        id: 1,
        grid_key: 'grids.tenant-users',
        name: 'Pending only',
        filter_sets: [],
        sorts: [],
        visibility: [],
        page_size: 25,
        is_default: false,
        updated_at: null,
        ...overrides,
    };
}

const pending = view({ id: 1, name: 'Pending only', is_default: true });
const recent = view({ id: 2, name: 'Recent' });

function gridViews(overrides: Partial<GridViews> = {}): GridViews {
    return {
        views: [pending, recent],
        activeView: null,
        isDirty: false,
        busy: false,
        status: 'ready' as const,
        select: vi.fn(),
        reset: vi.fn(),
        save: vi.fn(async () => {}),
        saveAs: vi.fn(async () => ({ saved: true as const })),
        rename: vi.fn(async () => ({ saved: true as const })),
        remove: vi.fn(async () => {}),
        makeDefault: vi.fn(async () => {}),
        clearDefault: vi.fn(async () => {}),
        ...overrides,
    };
}

async function openMenu() {
    await userEvent.click(screen.getByTestId('grid-view-picker'));

    return screen.findByRole('menu');
}

function menuItem(name: string) {
    return screen.queryByRole('menuitem', { name });
}

describe('GridViewPicker', () => {
    it('names the applied view, with the built-in Default when none is', () => {
        renderWithTooltips(<GridViewPicker views={gridViews()} />);

        expect(screen.getByTestId('grid-view-picker')).toHaveTextContent(
            'View: Default',
        );
    });

    it('truncates a long view name instead of widening the toolbar', () => {
        renderWithTooltips(
            <GridViewPicker
                views={gridViews({
                    activeView: view({ id: 3, name: 'x'.repeat(100) }),
                })}
            />,
        );

        expect(screen.getByText(`View: ${'x'.repeat(100)}`)).toHaveClass(
            'truncate',
        );
        expect(screen.getByTestId('grid-view-picker')).toHaveClass('max-w-48');
    });

    it('shows a dot while the grid differs from its view', () => {
        renderWithTooltips(
            <GridViewPicker
                views={gridViews({ activeView: recent, isDirty: true })}
            />,
        );

        expect(screen.getByTestId('grid-view-picker')).toHaveTextContent(
            'View: Recent•(unsaved changes)',
        );
    });

    it('lists Default first, then the person’s views with a star on their default', async () => {
        renderWithTooltips(<GridViewPicker views={gridViews()} />);
        await openMenu();

        const items = screen.getAllByRole('menuitemradio');
        expect(items.map((item) => item.textContent)).toEqual([
            'Default',
            'Pending only★(default)',
            'Recent',
        ]);
        expect(items[0]).toHaveAttribute('aria-checked', 'true');
    });

    it('applies the view picked from the list', async () => {
        const views = gridViews();
        renderWithTooltips(<GridViewPicker views={views} />);
        await openMenu();

        await userEvent.click(
            screen.getByRole('menuitemradio', { name: 'Recent' }),
        );

        expect(views.select).toHaveBeenCalledWith(recent);
    });

    it('switches at once when the grid is clean, with no dialog', async () => {
        const views = gridViews({ activeView: recent });
        renderWithTooltips(<GridViewPicker views={views} />);
        await openMenu();

        await userEvent.click(
            screen.getByRole('menuitemradio', { name: 'Default' }),
        );

        expect(views.select).toHaveBeenCalledWith(null);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('asks before a dirty grid switches, naming the view whose changes would be lost', async () => {
        const views = gridViews({ activeView: recent, isDirty: true });
        renderWithTooltips(<GridViewPicker views={views} />);
        await openMenu();

        await userEvent.click(
            screen.getByRole('menuitemradio', { name: 'Default' }),
        );

        const dialog = await screen.findByRole('dialog');
        expect(dialog).toHaveTextContent('Discard unsaved changes?');
        expect(dialog).toHaveTextContent(
            'Your changes to Recent will be lost.',
        );
        expect(views.select).not.toHaveBeenCalled();
    });

    it('names Default when the dirty grid is on the built-in view', async () => {
        renderWithTooltips(
            <GridViewPicker views={gridViews({ isDirty: true })} />,
        );
        await openMenu();

        await userEvent.click(
            screen.getByRole('menuitemradio', { name: 'Recent' }),
        );

        expect(await screen.findByRole('dialog')).toHaveTextContent(
            'Your changes to Default will be lost.',
        );
    });

    it('keeps the view when the switch is cancelled', async () => {
        const views = gridViews({ activeView: recent, isDirty: true });
        renderWithTooltips(<GridViewPicker views={views} />);
        await openMenu();
        await userEvent.click(
            screen.getByRole('menuitemradio', { name: 'Default' }),
        );

        await userEvent.click(
            await screen.findByRole('button', { name: 'Cancel' }),
        );

        await waitFor(() =>
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
        );
        expect(views.select).not.toHaveBeenCalled();
    });

    it('switches once the changes are discarded', async () => {
        const views = gridViews({ activeView: recent, isDirty: true });
        renderWithTooltips(<GridViewPicker views={views} />);
        await openMenu();
        await userEvent.click(
            screen.getByRole('menuitemradio', {
                name: /^Pending only/,
            }),
        );

        await userEvent.click(
            await screen.findByRole('button', { name: 'Discard' }),
        );

        expect(views.select).toHaveBeenCalledWith(pending);
        await waitFor(() =>
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
        );
    });

    it('offers only Save as and Reset on the read-only Default view', async () => {
        renderWithTooltips(
            <GridViewPicker views={gridViews({ isDirty: true })} />,
        );
        await openMenu();

        expect(menuItem('Save')).toBeNull();
        expect(menuItem('Save as new view…')).toBeInTheDocument();
        expect(menuItem('Reset')).not.toHaveAttribute('data-disabled');
        expect(menuItem('Rename…')).toBeNull();
        expect(menuItem('Delete')).toBeNull();
        expect(menuItem('Make default')).toBeNull();
    });

    it('offers Save on the person’s own view only once it is dirty', async () => {
        renderWithTooltips(
            <GridViewPicker views={gridViews({ activeView: recent })} />,
        );
        await openMenu();

        expect(menuItem('Save')).toBeNull();
        expect(menuItem('Reset')).toHaveAttribute('data-disabled');
    });

    it('saves the dirty view in place', async () => {
        const views = gridViews({ activeView: recent, isDirty: true });
        renderWithTooltips(<GridViewPicker views={views} />);
        await openMenu();

        await userEvent.click(menuItem('Save')!);

        expect(views.save).toHaveBeenCalled();
    });

    it('resets the grid to its view', async () => {
        const views = gridViews({ activeView: recent, isDirty: true });
        renderWithTooltips(<GridViewPicker views={views} />);
        await openMenu();

        await userEvent.click(menuItem('Reset')!);

        expect(views.reset).toHaveBeenCalled();
    });

    it('saves the grid as a new view under the typed name', async () => {
        const views = gridViews();
        renderWithTooltips(<GridViewPicker views={views} />);
        await openMenu();
        await userEvent.click(menuItem('Save as new view…')!);

        const save = await screen.findByRole('button', { name: 'Save' });
        expect(save).toBeDisabled();

        await userEvent.type(screen.getByLabelText('Name'), '  Mine  ');
        await userEvent.click(save);

        expect(views.saveAs).toHaveBeenCalledWith('Mine');
        await waitFor(() =>
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
        );
    });

    it('keeps the name dialog open with the server’s message when it refuses the name', async () => {
        const views = gridViews({
            saveAs: vi.fn(async () => ({
                saved: false as const,
                nameError: 'That name is taken.',
            })),
        });
        renderWithTooltips(<GridViewPicker views={views} />);
        await openMenu();
        await userEvent.click(menuItem('Save as new view…')!);

        await userEvent.type(await screen.findByLabelText('Name'), 'Recent');
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));

        expect(
            await screen.findByText('That name is taken.'),
        ).toBeInTheDocument();
        expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('keeps the name dialog open while its request is in flight, so a refused name is shown', async () => {
        let answer: (result: NameResult) => void = () => {};
        const saveAs = vi.fn(
            () => new Promise<NameResult>((resolve) => (answer = resolve)),
        );
        const { rerender } = renderWithTooltips(
            <GridViewPicker views={gridViews({ saveAs })} />,
        );
        await openMenu();
        await userEvent.click(menuItem('Save as new view…')!);

        await userEvent.type(await screen.findByLabelText('Name'), 'Recent');
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));
        rerender(
            <TooltipProvider>
                <GridViewPicker views={gridViews({ saveAs, busy: true })} />
            </TooltipProvider>,
        );
        await userEvent.keyboard('{Escape}');
        await act(async () =>
            answer({ saved: false, nameError: 'That name is taken.' }),
        );

        expect(
            await screen.findByText('That name is taken.'),
        ).toBeInTheDocument();
        expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('keeps the name dialog open with nothing under Name when the refusal is not about the name', async () => {
        const views = gridViews({
            saveAs: vi.fn(async () => ({
                saved: false as const,
                nameError: null,
            })),
        });
        renderWithTooltips(<GridViewPicker views={views} />);
        await openMenu();
        await userEvent.click(menuItem('Save as new view…')!);

        await userEvent.type(await screen.findByLabelText('Name'), 'Mine');
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(views.saveAs).toHaveBeenCalled());
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(
            screen.getByRole('dialog').querySelector('.text-red-600'),
        ).toBeNull();
    });

    it('renames the view, refusing an unchanged name', async () => {
        const views = gridViews({ activeView: recent });
        renderWithTooltips(<GridViewPicker views={views} />);
        await openMenu();
        await userEvent.click(menuItem('Rename…')!);

        const input = await screen.findByLabelText('Name');
        expect(input).toHaveValue('Recent');
        expect(screen.getByRole('button', { name: 'Rename' })).toBeDisabled();

        await userEvent.clear(input);
        await userEvent.type(input, 'Latest');
        await userEvent.click(screen.getByRole('button', { name: 'Rename' }));

        expect(views.rename).toHaveBeenCalledWith('Latest');
    });

    it('deletes the view only once confirmed', async () => {
        const views = gridViews({ activeView: recent });
        renderWithTooltips(<GridViewPicker views={views} />);
        await openMenu();
        await userEvent.click(menuItem('Delete')!);

        expect(await screen.findByText('Delete “Recent”?')).toBeInTheDocument();
        expect(views.remove).not.toHaveBeenCalled();

        await userEvent.click(screen.getByRole('button', { name: 'Delete' }));

        expect(views.remove).toHaveBeenCalled();
        await waitFor(() =>
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
        );
    });

    it('cancels a delete without touching the view', async () => {
        const views = gridViews({ activeView: recent });
        renderWithTooltips(<GridViewPicker views={views} />);
        await openMenu();
        await userEvent.click(menuItem('Delete')!);

        await userEvent.click(
            await screen.findByRole('button', { name: 'Cancel' }),
        );

        expect(views.remove).not.toHaveBeenCalled();
    });

    it('makes a view the default, or clears the default it is', async () => {
        const views = gridViews({ activeView: recent });
        const { unmount } = renderWithTooltips(
            <GridViewPicker views={views} />,
        );
        await openMenu();
        expect(menuItem('Clear default')).toBeNull();
        await userEvent.click(menuItem('Make default')!);
        expect(views.makeDefault).toHaveBeenCalled();
        unmount();

        const defaulted = gridViews({ activeView: pending });
        renderWithTooltips(<GridViewPicker views={defaulted} />);
        await openMenu();
        expect(menuItem('Make default')).toBeNull();
        await userEvent.click(menuItem('Clear default')!);
        expect(defaulted.clearDefault).toHaveBeenCalled();
    });

    it('disables every action while a request is in flight', async () => {
        renderWithTooltips(
            <GridViewPicker
                views={gridViews({
                    activeView: recent,
                    isDirty: true,
                    busy: true,
                })}
            />,
        );
        await openMenu();

        for (const name of [
            'Save',
            'Save as new view…',
            'Reset',
            'Rename…',
            'Make default',
            'Delete',
        ]) {
            expect(menuItem(name)).toHaveAttribute('data-disabled');
        }
    });
});
