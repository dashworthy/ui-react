import { Pencil, Trash2 } from 'lucide-react';
import { createElement } from 'react';
import type { ToolbarItem } from '../../components/toolbar';
import { ToolbarItemKind } from '../../components/toolbar';
import type {
    GridRow,
    GridToolbarItem,
    RowAction,
    RowActionIntent,
} from './types';

/** The icon every page's standard row actions share. */
const INTENT_ICONS: Record<RowActionIntent, React.ReactNode> = {
    edit: createElement(Pencil, { className: 'size-4' }),
    delete: createElement(Trash2, { className: 'size-4' }),
};

/** The order standard row actions take on the toolbar: edit, then delete. */
const INTENT_ORDER: RowActionIntent[] = ['edit', 'delete'];

function bindEnabled(
    action: Pick<RowAction, 'enabled'>,
    rows: GridRow[],
): () => boolean {
    return () => (action.enabled ? action.enabled(rows) : rows.length > 0);
}

function bindIntentAction(
    action: RowAction & { intent: RowActionIntent },
    rows: GridRow[],
): ToolbarItem {
    return {
        kind: ToolbarItemKind.Button,
        label: action.label,
        icon: INTENT_ICONS[action.intent],
        run: () => action.run(rows),
        enabled: bindEnabled(action, rows),
        destructive: action.intent === 'delete',
    };
}

function hasIntent(
    action: RowAction,
): action is RowAction & { intent: RowActionIntent } {
    return action.intent !== undefined;
}

/**
 * Close grid toolbar items over the current selection so the generic
 * Toolbar can render them without knowing about the grid. Grid default:
 * items are disabled until at least one row is selected.
 *
 * Standard actions are drawn the same on every page: an `edit` or `delete`
 * intent leaves its menu and becomes a toolbar icon button ahead of every
 * other item, edits (Pencil) then deletes (Trash2, destructive), each in
 * the order the page gave them. One that is not `visible` is left out. A
 * menu left with no actions is dropped.
 */
export function bindGridToolbarItems(
    items: GridToolbarItem[],
    rows: GridRow[],
): ToolbarItem[] {
    const intentActions = items
        .flatMap((item) =>
            item.kind === ToolbarItemKind.Menu
                ? item.items.filter(hasIntent)
                : [],
        )
        .filter((action) => action.visible !== false);

    const intentButtons = INTENT_ORDER.flatMap((intent) =>
        intentActions
            .filter((action) => action.intent === intent)
            .map((action) => bindIntentAction(action, rows)),
    );

    const otherItems = items.flatMap((item): ToolbarItem[] => {
        if (item.kind === ToolbarItemKind.Button) {
            return [
                {
                    kind: ToolbarItemKind.Button,
                    label: item.label,
                    icon: item.icon,
                    run: () => item.run(rows),
                    enabled: bindEnabled(item, rows),
                },
            ];
        }

        const menuActions = item.items.filter((action) => !hasIntent(action));

        if (menuActions.length === 0) {
            return [];
        }

        return [
            {
                kind: ToolbarItemKind.Menu,
                label: item.label,
                icon: item.icon,
                items: menuActions.map((action) => ({
                    label: action.label,
                    icon: action.icon,
                    run: () => action.run(rows),
                    enabled: bindEnabled(action, rows),
                })),
            },
        ];
    });

    return [...intentButtons, ...otherItems];
}
