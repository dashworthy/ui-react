import { ChevronRight, Link2 } from 'lucide-react';
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';

import { readFields, rowMatches } from '../../lib/docs/field-table';
import type { FieldRead } from '../../lib/docs/field-table';
import { followFragment, fragmentTarget, showTarget } from '../../lib/docs/fragment';
import { FOCUS } from '../../lib/docs/tokens';
import { cn } from '../../lib/utils';

/*
 * FieldTable: a reference table, such as field, required and meaning. A
 * table on wider screens; on a phone, each row stacks. A Required column of
 * yes and no becomes a badge on the field, and a Default column a line under
 * it. Each row has an anchor. A row whose meaning links to another field
 * table on the page, such as `to` and its routes, opens that table in place.
 * A long table can be filtered, by text and to the required fields.
 */

// A link in a cell is underlined, as in the article: the accent alone is too close to the text to mark it.
const CELL =
    '[&_code]:rounded-[2px] [&_code]:bg-[#f1f2f4] [&_code]:px-[2px] [&_code]:py-[1px] [&_code]:font-mono [&_code]:text-[0.9em] [&_code]:text-docs-ink [&_a]:text-docs-accent [&_a]:underline [&_a]:underline-offset-2';

/*
 * Each border sets its own style and width, as `border` and `border-b` read a
 * variable that only an @property rule sets, and a shadow root registers none.
 */

/** A long table gets a filter. */
const FILTER_FROM = 8;

/** A row of a field table. */
export type FieldTableRow = {
    /** One cell for each column of the head: the field first, then such as Required and what it means. */
    cells: ReactNode[];
    /** The row's anchor: its section's id and the field, such as `agent-stages-worker`. */
    id?: string | null;
    /** Another field table of the page, that the row opens in place, such as `to` and its routes. */
    nested?: FieldTableNested | null;
};

/** Another field table of the page, that a row opens in place. Its rows' anchors and nested tables are not drawn. */
export type FieldTableNested = {
    /** The id of the section the table is in, for its "Go to the section" link. */
    section: string;
    /** The section's title, such as `Routes`. */
    title: string;
    head: string[];
    rows: FieldTableRow[];
};

export type FieldTableProps = {
    /** The column labels. A Required or Default column is read into each row's field. */
    head: string[];
    rows: FieldTableRow[];
};

/** A row's cells as the filter reads them: what is marked `data-cell`, which leaves out labels and buttons. */
function textOf(row: HTMLTableRowElement): string {
    return [...row.querySelectorAll('[data-cell]')].map((cell) => cell.textContent ?? '').join(' ');
}

function NameCell({ row, read, id }: { row: FieldTableRow; read: FieldRead; id: string | null }) {
    const nameId = useId();
    const linkId = useId();

    return (
        <>
            <div className="flex items-center gap-1">
                <span id={nameId} data-cell className={cn(CELL, 'font-semibold text-docs-ink sm:font-normal')}>
                    {row.cells[0]}
                </span>
                {id && (
                    <a
                        id={linkId}
                        href={`#${id}`}
                        // In a shadow root the browser finds no fragment there, so the link scrolls to its row itself.
                        onClick={followFragment}
                        // "Link to" and the field's name.
                        aria-label="Link to"
                        aria-labelledby={`${linkId} ${nameId}`}
                        className={cn(
                            'rounded-[2px] p-0.5 text-slate-500 opacity-0 transition-opacity group-hover/row:opacity-100 hover:text-docs-accent focus-visible:opacity-100',
                            FOCUS.ring,
                        )}
                    >
                        <Link2 className="size-3.5" aria-hidden="true" />
                    </a>
                )}
            </div>
            {(read.required || read.fallback !== null) && (
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] whitespace-normal text-slate-500">
                    {read.required && (
                        <span className="rounded-[2px] border-solid [border-width:1px] border-docs-ink/15 px-1.5 py-px font-mono text-[10px] tracking-wide text-docs-ink uppercase">
                            Required
                        </span>
                    )}
                    {read.fallback !== null && (
                        <span className={CELL}>
                            Default <span data-cell>{read.fallback}</span>
                        </span>
                    )}
                </div>
            )}
        </>
    );
}

type Item = {
    /** The row's place in the whole table, which stays as the filter hides rows. */
    key: number;
    row: FieldTableRow;
    read: FieldRead;
    id: string | null;
    nested: FieldTableNested | null;
    /** Hidden by the filter: the row stays in the page, for its text and its anchor. */
    hidden?: boolean;
};

/** The set with `name` added, or taken out when it is in it. */
function toggled<T>(set: ReadonlySet<T>, name: T): ReadonlySet<T> {
    const next = new Set(set);

    if (!next.delete(name)) {
        next.add(name);
    }

    return next;
}

function Rows({
    head,
    columns,
    items,
    compact = false,
    bodyRef,
}: {
    head: string[];
    columns: number[];
    items: Item[];
    compact?: boolean;
    bodyRef?: Ref<HTMLTableSectionElement>;
}) {
    // The open rows, by id, or by place for a row with none, so an open table stays with its row as the rows change.
    const [open, setOpen] = useState<ReadonlySet<string | number>>(() => new Set());
    const base = useId();
    // Two columns need no labels on a phone: the name, then what it means.
    const labels = columns.length > 2;

    return (
        <tbody ref={bodyRef} className="max-sm:block">
            {items.map(({ key: r, row, read, id, nested: inner, hidden = false }) => {
                const panel = `${base}-${r}`;
                const name = id ?? r;
                const shown = open.has(name);

                return (
                    <Fragment key={r}>
                        <tr
                            id={id ?? undefined}
                            data-row
                            hidden={hidden}
                            className="group/row scroll-mt-24 [border-bottom-style:solid] [border-bottom-width:1px] border-docs-line align-top target:bg-[#fffbeb] data-[targeted]:bg-[#fffbeb] max-sm:block max-sm:py-3"
                        >
                            {columns.map((c, n) => (
                                <td
                                    key={c}
                                    className={cn(
                                        'text-docs-body max-sm:block',
                                        compact ? 'py-2 pr-3' : 'py-2.5 pr-4',
                                        'max-sm:p-0',
                                        n === 0 ? 'sm:whitespace-nowrap' : 'max-sm:mt-1',
                                    )}
                                >
                                    {n === 0 ? (
                                        <NameCell row={row} read={read} id={id} />
                                    ) : (
                                        <>
                                            {labels && (
                                                <span className="mr-1.5 text-[12px] font-semibold text-slate-500 sm:hidden">
                                                    {head[c]}
                                                </span>
                                            )}
                                            <span data-cell className={CELL}>
                                                {row.cells[c]}
                                            </span>
                                            {inner && n === columns.length - 1 && (
                                                <button
                                                    type="button"
                                                    aria-expanded={shown}
                                                    aria-controls={panel}
                                                    onClick={() => setOpen((was) => toggled(was, name))}
                                                    className={cn(
                                                        'mt-1 flex items-center gap-1 rounded-[2px] text-[12.5px] font-medium text-docs-accent hover:underline',
                                                        FOCUS.ring,
                                                    )}
                                                >
                                                    <ChevronRight
                                                        aria-hidden="true"
                                                        className={cn('size-3.5 transition-transform', shown && 'rotate-90')}
                                                    />
                                                    {shown ? 'Hide' : 'Show'} the fields of {inner.title}
                                                </button>
                                            )}
                                        </>
                                    )}
                                </td>
                            ))}
                        </tr>
                        {inner && shown && (
                            <tr id={panel} hidden={hidden} className="[border-bottom-style:solid] [border-bottom-width:1px] border-docs-line max-sm:block">
                                <td colSpan={columns.length} className="pt-1 pb-3 max-sm:block sm:pl-6">
                                    <NestedTable fields={inner} />
                                </td>
                            </tr>
                        )}
                    </Fragment>
                );
            })}
        </tbody>
    );
}

/** Another table of the page, opened in a row: smaller, with no anchors. */
function NestedTable({ fields }: { fields: FieldTableNested }) {
    const read = readFields(
        fields.head,
        fields.rows.map((row) => row.cells),
    );

    // It spans every column of the table it opens in, whose columns take their width from what they hold.
    // Width 0, and at least the row's width, fills the row and widens no column, so the columns keep their width as it opens.
    return (
        <div className="w-0 min-w-full [border-left-style:solid] [border-left-width:2px] border-docs-accent/25 pl-3 sm:pl-4">
            <p className="mb-1 flex items-center gap-2 font-mono text-[11px] tracking-wide text-slate-500 uppercase">
                {fields.title}
                <a
                    href={`#${fields.section}`}
                    // In a shadow root the browser finds no fragment there, so the link scrolls to its section itself.
                    onClick={followFragment}
                    className={cn('rounded-[2px] tracking-normal text-docs-accent normal-case hover:underline', FOCUS.ring)}
                >
                    Go to the section
                </a>
            </p>
            <table className="w-full border-collapse text-left text-[13.5px] leading-[1.55] max-sm:block">
                <Head head={fields.head} columns={read.columns} />
                <Rows
                    head={fields.head}
                    columns={read.columns}
                    items={fields.rows.map((row, key) => ({
                        key,
                        row,
                        read: read.rows[key]!,
                        id: null,
                        nested: null,
                    }))}
                    compact
                />
            </table>
        </div>
    );
}

function Head({ head, columns }: { head: string[]; columns: number[] }) {
    return (
        <thead className="max-sm:sr-only">
            <tr className="[border-bottom-style:solid] [border-bottom-width:1px] border-docs-line">
                {columns.map((c) => (
                    <th key={c} className="py-2 pr-4 text-[12px] font-semibold text-slate-500">
                        {head[c]}
                    </th>
                ))}
            </tr>
        </thead>
    );
}

/**
 * The table of a format's fields. Its cells are React content; the filter
 * reads each row's text from the page, so it needs no text of its own.
 */
export function FieldTable({ head, rows }: FieldTableProps) {
    const read = readFields(
        head,
        rows.map((row) => row.cells),
    );
    const [query, setQuery] = useState('');
    const [onlyRequired, setOnlyRequired] = useState(false);
    // Each row's text, read from the page once it is drawn: the filter matches it.
    const [texts, setTexts] = useState<string[]>([]);
    const body = useRef<HTMLTableSectionElement>(null);
    const filterId = useId();
    const filtered = rows.length >= FILTER_FROM;
    const choose = read.hasRequired && read.rows.some((row) => !row.required);
    const items: Item[] = rows.map((row, key) => {
        const fields = read.rows[key]!;

        return {
            key,
            row,
            read: fields,
            id: row.id ?? null,
            nested: row.nested ?? null,
            hidden: (onlyRequired && !fields.required) || !rowMatches(texts[key] ?? '', query),
        };
    });
    const shown = items.filter((item) => !item.hidden).length;

    // In a shadow root the browser finds no fragment there, so a hash that names a row, from a shared link or Back,
    // marks that row and scrolls to it, as it is drawn and as the hash changes.
    useEffect(() => {
        const table = body.current;
        const root = table?.getRootNode();

        if (!table || !(root instanceof ShadowRoot)) {
            return;
        }

        const follow = () => {
            const row = fragmentTarget(root, location.hash);

            if (row !== null && table.contains(row) && row.hasAttribute('data-row')) {
                showTarget(root, row);
            }
        };

        follow();
        window.addEventListener('hashchange', follow);

        return () => window.removeEventListener('hashchange', follow);
    }, []);

    // Every row stays in the page as the filter hides it, so its text is always there to read.
    useLayoutEffect(() => {
        const next = [...(body.current?.rows ?? [])].filter((tr) => tr.hasAttribute('data-row')).map(textOf);

        setTexts((was) => (was.length === next.length && was.every((text, n) => text === next[n]) ? was : next));
    });

    return (
        <div className="not-prose my-6">
            {(filtered || choose) && (
                <div className="mb-2 flex flex-wrap items-center gap-2">
                    {filtered && (
                        <>
                            <label htmlFor={filterId} className="sr-only">
                                Filter the fields
                            </label>
                            <input
                                id={filterId}
                                type="search"
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                                placeholder={`Filter ${rows.length} ${head[0]?.toLowerCase() ?? 'row'}s`}
                                // The placeholder is the only visible label, so it is text at 4.5:1; the edge marks the field at 3:1.
                                className={cn(
                                    'h-8 w-full max-w-[240px] min-w-0 rounded-[2px] border-solid [border-width:1px] border-slate-500 bg-white px-2.5 text-[13px] text-docs-ink placeholder:text-slate-500',
                                    FOCUS.ring,
                                )}
                            />
                        </>
                    )}
                    {choose && (
                        <div
                            role="group"
                            aria-label="Show"
                            className="inline-flex rounded-[2px] border-solid [border-width:1px] border-docs-line bg-docs-surface p-0.5"
                        >
                            {(
                                [
                                    [false, 'All'],
                                    [true, 'Required'],
                                ] as const
                            ).map(([value, label]) => (
                                <button
                                    key={label}
                                    type="button"
                                    aria-pressed={onlyRequired === value}
                                    onClick={() => setOnlyRequired(value)}
                                    // The pressed one is filled in the accent, 3:1 on the surface behind it.
                                    // Its colours change with no motion for those who ask for none, and its outline colour not at all:
                                    // transition-colors would fade the focus ring in from the text's colour.
                                    className={cn(
                                        'h-6 rounded-[2px] px-2 text-[12px] font-medium motion-safe:transition-[color,background-color]',
                                        FOCUS.ring,
                                        onlyRequired === value
                                            ? 'bg-docs-accent text-white'
                                            : 'text-slate-500 hover:text-docs-ink',
                                    )}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    )}
                    {/* In the page from the start, empty, so a screen reader reads the first count too. */}
                    <span aria-live="polite" className="text-[12px] text-slate-500">
                        {query !== '' || onlyRequired ? `${shown} of ${rows.length}` : ''}
                    </span>
                </div>
            )}
            <table className="w-full border-collapse text-left text-[14px] leading-[1.6] max-sm:block max-sm:[border-top-style:solid] max-sm:[border-top-width:1px] max-sm:border-docs-line">
                <Head head={head} columns={read.columns} />
                <Rows head={head} columns={read.columns} items={items} bodyRef={body} />
            </table>
            {shown === 0 && <p className="py-3 text-[13.5px] text-slate-500">No {head[0]?.toLowerCase() ?? 'row'} matches.</p>}
        </div>
    );
}
