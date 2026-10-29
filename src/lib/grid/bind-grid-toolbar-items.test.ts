import { Pencil, Trash2 } from 'lucide-react';
import { isValidElement } from 'react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ToolbarItemKind } from '../../components/toolbar';
import type { GridRow, GridToolbarItem } from './types';
import { bindGridToolbarItems } from './bind-grid-toolbar-items';

const rows: GridRow[] = [{ column_Id: 1 }];

function iconType(icon: ReactNode): unknown {
    return isValidElement(icon) ? icon.type : null;
}

describe('bindGridToolbarItems', () => {
    it('passes the bound rows to button run()', () => {
        const run = vi.fn();
        const items: GridToolbarItem[] = [
            {
                kind: ToolbarItemKind.Button,
                label: 'Export',
                icon: null,
                run,
            },
        ];

        const [bound] = bindGridToolbarItems(items, rows);

        if (bound.kind !== ToolbarItemKind.Button) {
            throw new Error('expected button');
        }

        bound.run();
        expect(run).toHaveBeenCalledWith(rows);
    });

    it('defaults enabled to "has selection" and honors overrides', () => {
        const items: GridToolbarItem[] = [
            {
                kind: ToolbarItemKind.Menu,
                label: 'Actions',
                items: [
                    { label: 'Delete', run: vi.fn() },
                    { label: 'Export all', run: vi.fn(), enabled: () => true },
                ],
            },
        ];

        const [noSelection] = bindGridToolbarItems(items, []);

        if (noSelection.kind !== ToolbarItemKind.Menu) {
            throw new Error('expected menu');
        }

        expect(noSelection.items[0].enabled!()).toBe(false);
        expect(noSelection.items[1].enabled!()).toBe(true);

        const [withSelection] = bindGridToolbarItems(items, rows);

        if (withSelection.kind !== ToolbarItemKind.Menu) {
            throw new Error('expected menu');
        }

        expect(withSelection.items[0].enabled!()).toBe(true);
    });

    /*
     | Edit and delete are not menu entries: they leave the Actions menu and
     | become toolbar icon buttons ahead of it, a Pencil then a Trash2, the
     | delete styled destructive. Any other action stays in the menu with
     | its own icon.
     */
    it('moves intent actions out of the menu into icon buttons before it, edit then delete', () => {
        const items: GridToolbarItem[] = [
            {
                kind: ToolbarItemKind.Menu,
                label: 'Actions',
                items: [
                    { label: 'Remove', intent: 'delete', run: vi.fn() },
                    { label: 'Resend', icon: 'own icon', run: vi.fn() },
                    { label: 'Change role', intent: 'edit', run: vi.fn() },
                ],
            },
        ];

        const bound = bindGridToolbarItems(items, rows);

        expect(bound.map((item) => [item.kind, item.label])).toEqual([
            [ToolbarItemKind.Button, 'Change role'],
            [ToolbarItemKind.Button, 'Remove'],
            [ToolbarItemKind.Menu, 'Actions'],
        ]);

        const [edit, remove, menu] = bound;

        if (
            edit.kind !== ToolbarItemKind.Button ||
            remove.kind !== ToolbarItemKind.Button ||
            menu.kind !== ToolbarItemKind.Menu
        ) {
            throw new Error('expected two buttons and a menu');
        }

        expect(iconType(edit.icon)).toBe(Pencil);
        expect(iconType(remove.icon)).toBe(Trash2);
        expect(Boolean(edit.destructive)).toBe(false);
        expect(remove.destructive).toBe(true);
        expect(menu.items.map((item) => item.label)).toEqual(['Resend']);
        expect(menu.items[0].icon).toBe('own icon');
    });

    it('drops the menu when only intent actions were in it', () => {
        const items: GridToolbarItem[] = [
            {
                kind: ToolbarItemKind.Menu,
                label: 'Actions',
                items: [{ label: 'Revoke', intent: 'delete', run: vi.fn() }],
            },
        ];

        expect(
            bindGridToolbarItems(items, rows).map((item) => item.label),
        ).toEqual(['Revoke']);
    });

    it('keeps two actions with the same intent, in their order', () => {
        const items: GridToolbarItem[] = [
            {
                kind: ToolbarItemKind.Menu,
                label: 'Actions',
                items: [
                    { label: 'Archive', intent: 'delete', run: vi.fn() },
                    { label: 'Rename', intent: 'edit', run: vi.fn() },
                    { label: 'Purge', intent: 'delete', run: vi.fn() },
                    { label: 'Retag', intent: 'edit', run: vi.fn() },
                ],
            },
        ];

        expect(
            bindGridToolbarItems(items, rows).map((item) => item.label),
        ).toEqual(['Rename', 'Retag', 'Archive', 'Purge']);
    });

    /*
     | An intent action the viewer may never use here is not offered at
     | all; one they may use but the selection does not fit is disabled.
     */
    it('leaves out an intent action that is not visible', () => {
        const items: GridToolbarItem[] = [
            {
                kind: ToolbarItemKind.Menu,
                label: 'Actions',
                items: [
                    {
                        label: 'Change role',
                        intent: 'edit',
                        visible: false,
                        run: vi.fn(),
                    },
                    { label: 'Remove', intent: 'delete', run: vi.fn() },
                ],
            },
        ];

        expect(
            bindGridToolbarItems(items, rows).map((item) => item.label),
        ).toEqual(['Remove']);
    });

    it('disables an intent button until enabled(rows) holds, and runs it with the rows', () => {
        const run = vi.fn();
        const items: GridToolbarItem[] = [
            {
                kind: ToolbarItemKind.Menu,
                label: 'Actions',
                items: [
                    { label: 'Remove', intent: 'delete', run },
                    {
                        label: 'Change role',
                        intent: 'edit',
                        run: vi.fn(),
                        enabled: (selected) => selected.length === 2,
                    },
                ],
            },
        ];

        const [editNone, removeNone] = bindGridToolbarItems(items, []);
        const [editOne, removeOne] = bindGridToolbarItems(items, rows);

        if (
            editNone.kind !== ToolbarItemKind.Button ||
            removeNone.kind !== ToolbarItemKind.Button ||
            editOne.kind !== ToolbarItemKind.Button ||
            removeOne.kind !== ToolbarItemKind.Button
        ) {
            throw new Error('expected buttons');
        }

        expect(removeNone.enabled!()).toBe(false);
        expect(removeOne.enabled!()).toBe(true);
        expect(editNone.enabled!()).toBe(false);
        expect(editOne.enabled!()).toBe(false);

        removeOne.run();
        expect(run).toHaveBeenCalledWith(rows);
    });

    it('passes the bound rows to menu action run()', () => {
        const run = vi.fn();
        const items: GridToolbarItem[] = [
            {
                kind: ToolbarItemKind.Menu,
                label: 'Actions',
                items: [{ label: 'Delete', run }],
            },
        ];

        const [bound] = bindGridToolbarItems(items, rows);

        if (bound.kind !== ToolbarItemKind.Menu) {
            throw new Error('expected menu');
        }

        bound.items[0].run();
        expect(run).toHaveBeenCalledWith(rows);
    });
});
