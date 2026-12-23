import { ArrowDown, ArrowUp, CalendarRange, Plus, Trash2, X } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useUiAdapter } from '../../adapter';
import {
    addCondition,
    addRange,
    addSet,
    draftOf,
    filterFieldsOf,
    filterSetsOf,
    incompleteConditionIds,
    removeCondition,
    removeSet,
    setMatch,
    updateCondition,
} from '../../lib/grid/filter-sort-draft';
import type { DraftSet } from '../../lib/grid/filter-sort-draft';
import { operatorsFor } from '../../lib/grid/filter-operators';
import { describeValue } from '../../lib/grid/filter-value';
import type { FloatingFilterSchema, GridColumnSchema } from '../../lib/grid/types';
import { cn } from '../../lib/utils';
import { Button } from '../button';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '../select';
import { ToggleGroup, ToggleGroupItem } from '../toggle-group';
import { FilterValueInput } from './filter-value-input';
import { DateRangeFilter } from './floating-filter-sidebar';
import { FilterSetOperator, SortOperator, useSortManager } from '../../headless';
import type { FilterOperator, FilterSetPayload, SortPayload } from '../../headless';

export type FilterSortValue = { filterSets: FilterSetPayload[]; sorts: SortPayload[] };

type FilterSortBuilderProps = {
    columns: GridColumnSchema[];
    floatingFilters: FloatingFilterSchema[];
    value: FilterSortValue;
    onApply: (value: FilterSortValue) => void;
    onCancel: () => void;
    /** Which tab opens first. */
    initialTab?: 'filters' | 'sort' | 'extra';
    /** False for a visualization that has no sort (a chart or metric): the Sort tab is left out. */
    showSort?: boolean;
    /** A host's own section, as a third tab; Apply applies it with the rest. */
    extraTab?: { label: string; content: ReactNode };
    /** The Apply button's label. */
    applyLabel?: string;
};

/**
 * The Advanced filter and sort builder: every filter set on a grid (several
 * sets, AND-ed together, each matching all or any of its conditions, over
 * columns and floating fields) and its ordered sorts. Edits are a draft,
 * seeded once at mount from `value`; Apply hands the whole of both back,
 * Cancel drops them. A host remounts it to start a fresh draft.
 */
export function FilterSortBuilder({
    columns,
    floatingFilters,
    value,
    onApply,
    onCancel,
    initialTab = 'filters',
    showSort = true,
    extraTab,
    applyLabel = 'Apply',
}: FilterSortBuilderProps) {
    const { timezone } = useUiAdapter();
    const schema = useMemo(() => ({ columns, floating_filters: floatingFilters }), [columns, floatingFilters]);
    const fields = useMemo(() => filterFieldsOf(schema), [schema]);
    const fieldsByKey = useMemo(() => new Map(fields.map((field) => [field.field, field])), [fields]);
    const sortable = columns.filter((column) => column.is_sortable);
    const headerOf = (field: string) => fieldsByKey.get(field)?.header ?? columns.find((c) => c.field === field)?.header ?? field;

    const [tab, setTab] = useState(initialTab);
    const [draft, setDraft] = useState<DraftSet[]>(() => draftOf(value.filterSets, undefined, schema));
    const sortManager = useSortManager({
        initialSorts: value.sorts.map((sort) => ({ field: sort.field, operator: sort.sort_operator })),
    });
    const [nextSortField, setNextSortField] = useState('');

    const incomplete = incompleteConditionIds(draft);
    const sorts: SortPayload[] = sortManager.sorts.map((sort) => ({ field: sort.field, sort_operator: sort.operator }));
    const unsorted = sortable.filter((column) => !sorts.some((sort) => sort.field === column.field));

    const apply = () => {
        if (incomplete.size === 0) {
            onApply({ filterSets: filterSetsOf(draft, schema), sorts: showSort ? sorts : value.sorts });
        }
    };

    const clearAll = () => {
        setDraft([]);
        sortManager.clear();
    };

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="border-b p-3">
                <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    value={tab}
                    onValueChange={(next) => next && setTab(next as typeof tab)}
                    aria-label="Builder section"
                >
                    <ToggleGroupItem value="filters">Filters ({draft.length})</ToggleGroupItem>
                    {showSort && <ToggleGroupItem value="sort">Sort ({sorts.length})</ToggleGroupItem>}
                    {extraTab && <ToggleGroupItem value="extra">{extraTab.label}</ToggleGroupItem>}
                </ToggleGroup>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-3">
                {tab === 'extra' && extraTab ? (
                    extraTab.content
                ) : tab === 'filters' || !showSort ? (
                    <div className="flex flex-col gap-2">
                        {draft.length === 0 && (
                            <p className="text-sm text-muted-foreground">No filters. Every row is shown.</p>
                        )}
                        {draft.map((set, index) => {
                            const holdsRange = set.conditions.some((condition) => condition.kind === 'range');

                            return (
                                <Fragment key={set.id}>
                                    {index > 0 && (
                                        <p className="text-center text-xs font-medium text-muted-foreground" aria-hidden="true">
                                            AND
                                        </p>
                                    )}
                                    <section
                                        aria-label={`Filter set ${index + 1}`}
                                        className="flex flex-col gap-2 rounded-md border p-3"
                                    >
                                        <div className="flex items-center gap-2">
                                            <span className="text-sm font-medium">Set {index + 1}</span>
                                            <Select
                                                value={set.match}
                                                onValueChange={(next) =>
                                                    setDraft((current) => setMatch(current, set.id, next as FilterSetOperator))
                                                }
                                            >
                                                <SelectTrigger size="sm" className="w-32" aria-label={`Set ${index + 1} match`}>
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value={FilterSetOperator.And}>Match all</SelectItem>
                                                    <SelectItem value={FilterSetOperator.Or} disabled={holdsRange}>
                                                        Match any
                                                    </SelectItem>
                                                </SelectContent>
                                            </Select>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="ml-auto size-8"
                                                aria-label={`Remove set ${index + 1}`}
                                                onClick={() => setDraft((current) => removeSet(current, set.id))}
                                            >
                                                <Trash2 className="size-4" />
                                            </Button>
                                        </div>
                                        {holdsRange && (
                                            <p className="text-xs text-muted-foreground">
                                                A date range needs Match all: its two ends must both hold.
                                            </p>
                                        )}

                                        {set.conditions.map((condition) => {
                                            const isIncomplete = incomplete.has(condition.id);
                                            const remove = (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="size-8 shrink-0"
                                                    aria-label="Remove condition"
                                                    onClick={() =>
                                                        setDraft((current) => removeCondition(current, set.id, condition.id))
                                                    }
                                                >
                                                    <X className="size-3.5" />
                                                </Button>
                                            );

                                            if (condition.kind === 'range') {
                                                const filter = floatingFilters.find((f) => f.field === condition.field);

                                                return (
                                                    <div
                                                        key={condition.id}
                                                        data-incomplete={isIncomplete || undefined}
                                                        className={cn(
                                                            'flex items-end gap-1 rounded-md',
                                                            isIncomplete && 'ring-1 ring-destructive/50',
                                                        )}
                                                    >
                                                        <div className="flex-1">
                                                            {filter && (
                                                                <DateRangeFilter
                                                                    filter={filter}
                                                                    value={condition.value}
                                                                    timeZone={timezone}
                                                                    onChange={(_, next) =>
                                                                        setDraft((current) =>
                                                                            updateCondition(current, set.id, condition.id, {
                                                                                value: next,
                                                                            }),
                                                                        )
                                                                    }
                                                                />
                                                            )}
                                                        </div>
                                                        {remove}
                                                    </div>
                                                );
                                            }

                                            const field = fieldsByKey.get(condition.field);

                                            return (
                                                <div
                                                    key={condition.id}
                                                    data-incomplete={isIncomplete || undefined}
                                                    className={cn(
                                                        'flex flex-col gap-1 rounded-md sm:flex-row sm:items-center',
                                                        isIncomplete && 'ring-1 ring-destructive/50',
                                                    )}
                                                >
                                                    <Select
                                                        value={condition.field}
                                                        onValueChange={(next) =>
                                                            setDraft((current) =>
                                                                updateCondition(current, set.id, condition.id, { field: next }, schema),
                                                            )
                                                        }
                                                    >
                                                        <SelectTrigger size="sm" className="w-full sm:w-40" aria-label="Filter field">
                                                            <SelectValue placeholder="Field" />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            {fields.some((f) => f.type !== 'floating') && (
                                                                <SelectGroup>
                                                                    <SelectLabel>Columns</SelectLabel>
                                                                    {fields
                                                                        .filter((f) => f.type !== 'floating')
                                                                        .map((f) => (
                                                                            <SelectItem key={f.field} value={f.field}>
                                                                                {f.header}
                                                                            </SelectItem>
                                                                        ))}
                                                                </SelectGroup>
                                                            )}
                                                            {floatingFilters.length > 0 && (
                                                                <SelectGroup>
                                                                    <SelectLabel>Dates</SelectLabel>
                                                                    {fields
                                                                        .filter((f) => f.type === 'floating')
                                                                        .map((f) => (
                                                                            <SelectItem key={f.field} value={f.field}>
                                                                                {f.header}
                                                                            </SelectItem>
                                                                        ))}
                                                                </SelectGroup>
                                                            )}
                                                        </SelectContent>
                                                    </Select>
                                                    <Select
                                                        value={condition.operator ?? ''}
                                                        disabled={!field}
                                                        onValueChange={(next) =>
                                                            setDraft((current) =>
                                                                updateCondition(current, set.id, condition.id, {
                                                                    operator: next as FilterOperator,
                                                                }),
                                                            )
                                                        }
                                                    >
                                                        <SelectTrigger size="sm" className="w-full sm:w-36" aria-label="Filter operator">
                                                            <SelectValue placeholder="Operator" />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            {operatorsFor(field?.operators ?? [], condition.operator).map((operator) => (
                                                                <SelectItem key={operator} value={operator}>
                                                                    {operator}
                                                                </SelectItem>
                                                            ))}
                                                        </SelectContent>
                                                    </Select>
                                                    <div className="flex min-w-0 flex-1 items-center gap-1">
                                                        <FilterValueInput
                                                            type={field?.type ?? 'text'}
                                                            raw={condition.raw}
                                                            placeholder={condition.kept ? describeValue(condition.kept.value) : undefined}
                                                            disabled={!field}
                                                            onChange={(raw) =>
                                                                setDraft((current) =>
                                                                    updateCondition(current, set.id, condition.id, { raw }),
                                                                )
                                                            }
                                                            onSubmit={apply}
                                                        />
                                                        {remove}
                                                    </div>
                                                </div>
                                            );
                                        })}

                                        <div className="flex flex-wrap gap-1">
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => setDraft((current) => addCondition(current, set.id))}
                                            >
                                                <Plus className="size-3.5" /> Condition
                                            </Button>
                                            {set.match === FilterSetOperator.And &&
                                                floatingFilters.map((filter) => (
                                                    <Button
                                                        key={filter.field}
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() =>
                                                            setDraft((current) => addRange(current, set.id, filter.field))
                                                        }
                                                    >
                                                        <CalendarRange className="size-3.5" /> {filter.header} range
                                                    </Button>
                                                ))}
                                        </div>
                                    </section>
                                </Fragment>
                            );
                        })}
                        <Button variant="outline" size="sm" className="self-start" onClick={() => setDraft((current) => addSet(current))}>
                            <Plus className="size-3.5" /> Filter set
                        </Button>
                    </div>
                ) : (
                    <div className="flex flex-col gap-2">
                        {sorts.length === 0 && (
                            <p className="text-sm text-muted-foreground">No sorts. The grid's default order applies.</p>
                        )}
                        <ol className="flex flex-col gap-1">
                            {sorts.map((sort, index) => (
                                <li key={sort.field} className="flex items-center gap-1 rounded-md border p-1.5">
                                    <span className="w-5 text-center text-xs text-muted-foreground">{index + 1}</span>
                                    <span className="flex-1 truncate text-sm">{headerOf(sort.field)}</span>
                                    <Select
                                        value={sort.sort_operator}
                                        onValueChange={(next) => sortManager.setSortOperator(sort.field, next as SortOperator)}
                                    >
                                        <SelectTrigger size="sm" className="w-32" aria-label={`${headerOf(sort.field)} direction`}>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value={SortOperator.Asc}>Ascending</SelectItem>
                                            <SelectItem value={SortOperator.Desc}>Descending</SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="size-8"
                                        aria-label={`Move ${headerOf(sort.field)} up`}
                                        disabled={index === 0}
                                        onClick={() => sortManager.moveSort(sort.field, index - 1)}
                                    >
                                        <ArrowUp className="size-4" />
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="size-8"
                                        aria-label={`Move ${headerOf(sort.field)} down`}
                                        disabled={index === sorts.length - 1}
                                        onClick={() => sortManager.moveSort(sort.field, index + 1)}
                                    >
                                        <ArrowDown className="size-4" />
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="size-8"
                                        aria-label={`Remove ${headerOf(sort.field)} sort`}
                                        onClick={() => sortManager.removeSort(sort.field)}
                                    >
                                        <X className="size-3.5" />
                                    </Button>
                                </li>
                            ))}
                        </ol>
                        {unsorted.length > 0 && (
                            <div className="flex items-center gap-1">
                                <Select value={nextSortField} onValueChange={setNextSortField}>
                                    <SelectTrigger size="sm" className="w-48" aria-label="Sort by field">
                                        <SelectValue placeholder="Sort by…" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {unsorted.map((column) => (
                                            <SelectItem key={column.field} value={column.field}>
                                                {column.header}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={!nextSortField}
                                    onClick={() => {
                                        sortManager.addSort({ field: nextSortField, operator: SortOperator.Asc });
                                        setNextSortField('');
                                    }}
                                >
                                    <Plus className="size-3.5" /> Sort
                                </Button>
                            </div>
                        )}
                    </div>
                )}
            </div>

            <div className="flex items-center gap-2 border-t p-3">
                <Button variant="ghost" size="sm" onClick={clearAll}>
                    Clear all
                </Button>
                {incomplete.size > 0 && (
                    <p role="status" className="text-xs text-destructive">
                        Finish or remove {incomplete.size === 1 ? 'the marked condition' : `${incomplete.size} marked conditions`}.
                    </p>
                )}
                <div className="ml-auto flex gap-2">
                    <Button variant="ghost" size="sm" onClick={onCancel}>
                        Cancel
                    </Button>
                    <Button size="sm" disabled={incomplete.size > 0} onClick={apply}>
                        {applyLabel}
                    </Button>
                </div>
            </div>
        </div>
    );
}
