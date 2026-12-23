import { ToolbarItemKind } from '../../components/toolbar';
import type {
    FilterOperator,
    FilterSetOperator,
    SortOperator,
} from '../../headless';

export { ToolbarItemKind };

export type ColumnType =
    | 'text'
    | 'number'
    | 'date'
    | 'datetime'
    | 'time'
    | 'boolean'
    | 'point'
    | 'chip';
export type ColumnPin = 'none' | 'left' | 'right';

export type GridColumnSchema = {
    field: string;
    header: string;
    type: ColumnType;
    pin: ColumnPin;
    is_row_key: boolean;
    is_sortable: boolean;
    is_filterable: boolean;
    is_hidden: boolean;
    meta: Record<string, unknown>;
};

export type FloatingFilterSchema = {
    field: string;
    header: string;
    type: 'date_range';
    meta: Record<string, unknown>;
};

export type DefaultSort = { field: string; sort_operator: SortOperator };

/** Whether one column is shown, as a dashboard widget saves it. */
export type ColumnVisibility = { field: string; is_hidden: boolean };

export type GridSchema = {
    visualization_key: string;
    columns: GridColumnSchema[];
    floating_filters: FloatingFilterSchema[];
    default_sorts: DefaultSort[];
    /** True when the grid keeps saved views; a page grid then shows the view picker. */
    views?: boolean;
};

/** A per-column filter value stored in TanStack columnFilters state. */
export type ColumnFilterValue = { operator: FilterOperator; value: unknown };

/**
 * What a column stores in TanStack columnFilters: a set of conditions plus how
 * they combine (Match All = And / Match Any = Or). One column → one wire set.
 */
export type ColumnFilterSet = {
    setOperator: FilterSetOperator;
    filters: ColumnFilterValue[];
};

/**
 * A page grid's quick search: a box at the start of its toolbar. What is
 * typed is searched for in each of `fields` (a row matches when any of them
 * contains it, ignoring case as the server compares), as one OR filter set
 * in the grid's filter list, so a saved view keeps it. `label` is the box's
 * accessible name and `placeholder` its hint, which is `label` when left out.
 */
export type GridSearch = {
    label: string;
    placeholder?: string;
    /** The fields searched, each a text column's field, such as `column_Name`. */
    fields: string[];
};

/**
 * One chip of a quick filter: its label, and the one filter it puts on the
 * quick filter's field. `filter: null` is the chip that clears the field's
 * filter, such as All.
 */
export type GridQuickFilterOption = {
    label: string;
    filter: ColumnFilterValue | null;
};

/**
 * A page grid's quick filter: a row of chips on its toolbar, one pressed at
 * a time, each setting `field`'s own filter (the set its column popover
 * edits) to the chip's filter. `label` names the group for assistive
 * technology.
 */
export type GridQuickFilter = {
    label: string;
    field: string;
    options: GridQuickFilterOption[];
};

/**
 * An item of a row's ⋯ menu: its label, an optional icon, and what it does
 * with the row. A destructive item takes the destructive colour, and is set
 * off by a separator from any item before it that is not.
 */
export type RowMenuItem<Row = GridRow> = {
    label: string;
    icon?: React.ReactNode;
    destructive?: boolean;
    /**
     * Keeps the item in its place, muted, where the arrow keys still reach
     * it, but no click or key runs it and the menu stays open.
     */
    disabled?: boolean;
    /**
     * Why a disabled item is disabled: a tooltip beside it while the pointer
     * or the focus is on it, and its accessible description. Shown only when
     * `disabled`, and not when blank.
     */
    disabledReason?: string;
    run: (row: Row) => void;
};

/** A grid row: a flat map of aliased field -> value (e.g. column_name -> 'Ada'). */
export type GridRow = Record<string, unknown>;

/**
 * One filter set of a data request: its conditions and how they combine.
 * The headless entry's `FilterSetPayload` is the same wire shape, generic
 * over a filter set builder's fields: given them, a condition's field is one
 * of their keys and its value is `FilterValue | null`, that field's type or a
 * list of it. A grid learns its fields from its schema at run time, so here a
 * field is any string and a value is `unknown`, as `FilterSetPayload` is with
 * no fields given.
 */
export type GridRequestFilterSet = {
    filter_set_operator: FilterSetOperator;
    filters: Array<{
        field: string;
        value: unknown;
        filter_operator: FilterOperator;
    }>;
};

export type GridRequestBody = {
    per_page: number;
    page: number;
    sorts: Array<{ field: string; sort_operator: SortOperator }>;
    filter_sets: GridRequestFilterSet[];
};

/** Laravel LengthAwarePaginator JSON (subset we consume). */
export type GridDataResponse = {
    data: GridRow[];
    current_page: number;
    per_page: number;
    total: number;
    last_page: number;
    from: number | null;
    to: number | null;
};

/**
 * The standard row actions. The grid draws them the same on every page: not
 * in the Actions menu but as toolbar icon buttons right after the add
 * action, `edit` a Pencil, then `delete` a Trash2 in the destructive colour.
 */
export type RowActionIntent = 'edit' | 'delete';

/**
 * An action on the selected rows. A standard action names its `intent` and
 * may not bring its own icon; any other action passes its own `icon`.
 *
 * A standard action is disabled while `enabled(rows)` is false, and left
 * out entirely when `visible` is false: a viewer who may never use it here
 * (they lack the permission) does not see it.
 */
export type RowAction<Row = GridRow> = {
    label: string;
    run: (rows: Row[]) => void;
    enabled?: (rows: Row[]) => boolean;
} & (
    | { intent: RowActionIntent; icon?: never; visible?: boolean }
    | { intent?: never; icon?: React.ReactNode; visible?: never }
);

/**
 * A grid page's add action, shown as the first toolbar item: an icon button
 * with the standard Plus icon, its label as accessible name and tooltip. A
 * viewer who may not use it does not see it (`visible: false`) rather than
 * seeing it disabled.
 */
export type GridPrimaryAction = {
    label: string;
    run: () => void;
    visible?: boolean;
};

/**
 * A grid-flavored toolbar item: run/enabled receive the currently selected
 * rows. Bound to the generic Toolbar via bindGridToolbarItems().
 */
export type GridToolbarItem<Row = GridRow> =
    | {
          kind: ToolbarItemKind.Menu;
          label: string;
          icon?: React.ReactNode;
          items: RowAction<Row>[];
      }
    | {
          kind: ToolbarItemKind.Button;
          /** Rendered as the tooltip text and the button's aria-label. */
          label: string;
          icon: React.ReactNode;
          run: (rows: Row[]) => void;
          enabled?: (rows: Row[]) => boolean;
      };
