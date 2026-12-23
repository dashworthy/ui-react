import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Toolbar, ToolbarItemKind } from './toolbar';
import type { ToolbarItem } from './toolbar';

describe('Toolbar', () => {
    it('renders as a contained bar with start/end content', () => {
        const { container } = render(
            <Toolbar start={<span>left</span>} end={<span>right</span>} />,
        );
        expect(container.firstElementChild!.className).toContain('border');

        const start = container.querySelector(
            '[data-slot="toolbar-start"]',
        ) as HTMLElement;
        const end = container.querySelector(
            '[data-slot="toolbar-end"]',
        ) as HTMLElement;
        expect(within(start).getByText('left')).toBeInTheDocument();
        expect(within(end).getByText('right')).toBeInTheDocument();
    });

    it('puts its lead content first in the start group, before its items and start content', () => {
        const startItems: ToolbarItem[] = [
            { kind: ToolbarItemKind.Button, label: 'Add', icon: <span>+</span>, run: vi.fn() },
        ];
        const { container } = render(
            <Toolbar lead={<input aria-label="Find" />} startItems={startItems} start={<span>left</span>} />,
        );
        const start = container.querySelector('[data-slot="toolbar-start"]') as HTMLElement;

        expect(start.firstElementChild).toBe(screen.getByRole('textbox', { name: 'Find' }));
        expect(within(start).getByRole('button', { name: 'Add' })).toBeInTheDocument();
        expect(start.lastElementChild).toBe(screen.getByText('left'));
    });

    it('opens a menu on click and runs its item', async () => {
        const run = vi.fn();
        const endItems: ToolbarItem[] = [
            {
                kind: ToolbarItemKind.Menu,
                label: 'Actions',
                items: [{ label: 'Delete', run }],
            },
        ];
        render(<Toolbar endItems={endItems} />);

        await userEvent.click(screen.getByRole('button', { name: /actions/i }));
        await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
        expect(run).toHaveBeenCalled();
    });

    it('aligns a menu\'s dropdown content to "end" when in endItems', async () => {
        const endItems: ToolbarItem[] = [
            {
                kind: ToolbarItemKind.Menu,
                label: 'Actions',
                items: [{ label: 'Delete', run: vi.fn() }],
            },
        ];
        render(<Toolbar endItems={endItems} />);

        await userEvent.click(screen.getByRole('button', { name: 'Actions' }));
        expect(screen.getByRole('menu')).toHaveAttribute('data-align', 'end');
    });

    it('aligns a menu\'s dropdown content to "start" when in startItems', async () => {
        const startItems: ToolbarItem[] = [
            {
                kind: ToolbarItemKind.Menu,
                label: 'View',
                items: [{ label: 'Refresh', run: vi.fn() }],
            },
        ];
        render(<Toolbar startItems={startItems} />);

        await userEvent.click(screen.getByRole('button', { name: 'View' }));
        expect(screen.getByRole('menu')).toHaveAttribute('data-align', 'start');
    });

    /*
     | A destructive item is styled as one and set off from the items
     | before it by a separator. An item with nothing before it gets none.
     */
    it('styles a destructive menu item and separates it from the items before it', async () => {
        const startItems: ToolbarItem[] = [
            {
                kind: ToolbarItemKind.Menu,
                label: 'Actions',
                items: [
                    { label: 'Edit', run: vi.fn() },
                    { label: 'Delete', run: vi.fn(), destructive: true },
                ],
            },
        ];
        render(<Toolbar startItems={startItems} />);

        await userEvent.click(screen.getByRole('button', { name: /actions/i }));

        const remove = screen.getByRole('menuitem', { name: 'Delete' });
        expect(remove).toHaveAttribute('data-variant', 'destructive');
        expect(screen.getByRole('menuitem', { name: 'Edit' })).toHaveAttribute(
            'data-variant',
            'default',
        );
        expect(remove.previousElementSibling).toHaveAttribute(
            'data-slot',
            'dropdown-menu-separator',
        );
    });

    it('draws no separator before a destructive item that is first', async () => {
        const startItems: ToolbarItem[] = [
            {
                kind: ToolbarItemKind.Menu,
                label: 'Actions',
                items: [{ label: 'Revoke', run: vi.fn(), destructive: true }],
            },
        ];
        render(<Toolbar startItems={startItems} />);

        await userEvent.click(screen.getByRole('button', { name: /actions/i }));

        expect(screen.getByRole('menu')).not.toContainElement(
            document.querySelector('[data-slot="dropdown-menu-separator"]'),
        );
    });

    it('disables a menu item when enabled() is false', async () => {
        const endItems: ToolbarItem[] = [
            {
                kind: ToolbarItemKind.Menu,
                label: 'Actions',
                items: [
                    { label: 'Delete', run: vi.fn(), enabled: () => false },
                ],
            },
        ];
        render(<Toolbar endItems={endItems} />);

        await userEvent.click(screen.getByRole('button', { name: /actions/i }));
        expect(
            screen.getByRole('menuitem', { name: 'Delete' }),
        ).toHaveAttribute('aria-disabled', 'true');
    });

    it('renders an icon button with tooltip label and runs it', async () => {
        const run = vi.fn();
        const endItems: ToolbarItem[] = [
            {
                kind: ToolbarItemKind.Button,
                label: 'Export',
                icon: <span aria-hidden>x</span>,
                run,
            },
        ];
        render(<Toolbar endItems={endItems} />);

        await userEvent.click(screen.getByRole('button', { name: 'Export' }));
        expect(run).toHaveBeenCalled();
    });

    it('disables an icon button when enabled() is false', () => {
        const endItems: ToolbarItem[] = [
            {
                kind: ToolbarItemKind.Button,
                label: 'Export',
                icon: <span aria-hidden>x</span>,
                run: vi.fn(),
                enabled: () => false,
            },
        ];
        render(<Toolbar endItems={endItems} />);
        expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
    });

    /*
     | A destructive icon button is not a filled red button: it stays a
     | plain icon button whose icon and hover are the destructive colour.
     */
    it('styles a destructive icon button with the destructive colour, not a fill', () => {
        const startItems: ToolbarItem[] = [
            {
                kind: ToolbarItemKind.Button,
                label: 'Remove',
                icon: <span aria-hidden>x</span>,
                run: vi.fn(),
                destructive: true,
            },
            {
                kind: ToolbarItemKind.Button,
                label: 'Change role',
                icon: <span aria-hidden>e</span>,
                run: vi.fn(),
            },
        ];
        render(<Toolbar startItems={startItems} />);

        const remove = screen.getByRole('button', { name: 'Remove' });
        expect(remove).toHaveClass(
            'text-destructive',
            'hover:bg-destructive/10',
        );
        expect(remove).not.toHaveClass('bg-destructive');
        expect(
            screen.getByRole('button', { name: 'Change role' }),
        ).not.toHaveClass('text-destructive');
    });

    /*
     | The start group leads with its config items; free-form start content
     | (a selection count, say) follows them.
     */
    it('renders startItems before the free-form start content', () => {
        const startItems: ToolbarItem[] = [
            {
                kind: ToolbarItemKind.Button,
                label: 'Refresh',
                icon: <span aria-hidden>r</span>,
                run: vi.fn(),
            },
        ];
        const { container } = render(
            <Toolbar startItems={startItems} start={<span>1 selected</span>} />,
        );

        const start = container.querySelector(
            '[data-slot="toolbar-start"]',
        ) as HTMLElement;
        expect(start.firstElementChild).toBe(
            screen.getByRole('button', { name: 'Refresh' }),
        );
        expect(start.lastElementChild).toHaveTextContent('1 selected');
    });

    it('places startItems in the start slot and endItems in the end slot', () => {
        const startItems: ToolbarItem[] = [
            {
                kind: ToolbarItemKind.Button,
                label: 'Refresh',
                icon: <span aria-hidden>r</span>,
                run: vi.fn(),
            },
        ];
        const endItems: ToolbarItem[] = [
            {
                kind: ToolbarItemKind.Button,
                label: 'Export',
                icon: <span aria-hidden>x</span>,
                run: vi.fn(),
            },
        ];
        const { container } = render(
            <Toolbar startItems={startItems} endItems={endItems} />,
        );

        const start = container.querySelector(
            '[data-slot="toolbar-start"]',
        ) as HTMLElement;
        const end = container.querySelector(
            '[data-slot="toolbar-end"]',
        ) as HTMLElement;
        expect(
            within(start).getByRole('button', { name: 'Refresh' }),
        ).toBeInTheDocument();
        expect(
            within(end).getByRole('button', { name: 'Export' }),
        ).toBeInTheDocument();
    });
});
