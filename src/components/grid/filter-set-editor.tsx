import { Plus, X } from 'lucide-react';
import { Fragment, useState } from 'react';
import {
    defaultOperatorFor,
    OPERATORS_BY_TYPE,
    operatorsFor,
} from '../../lib/grid/filter-operators';
import {
    describeValue,
    parseValue,
    showsValue,
    toRaw,
} from '../../lib/grid/filter-value';
import type { ColumnFilterSet, GridColumnSchema } from '../../lib/grid/types';
import { Button } from '../button';
import { CardFooter, CardHeader } from '../card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../select';
import { Separator } from '../separator';
import { FilterValueInput } from './filter-value-input';
import {
    FilterSetOperator,
    useFilterSetBuilder,
} from '../../headless';
import type { FilterOperator } from '../../headless';

type FilterSetEditorProps = {
    column: GridColumnSchema;
    value: ColumnFilterSet | undefined;
    onApply: (value: ColumnFilterSet | undefined) => void;
    onClear: () => void;
};

/**
 * The column filter popover body: a multi-condition builder over the package's
 * useFilterSetBuilder. Draft condition values are raw strings; they are parsed
 * on Apply. The builder is seeded once at mount from `value` — the wrapper
 * remounts this on each popover open, which is what discards abandoned edits.
 *
 * A committed value the text box cannot show (see `showsValue`), such as a
 * quick filter's `[null]`, is kept on its condition and applied again as it
 * was until that condition is edited; its box shows it in words as a hint.
 */
export function FilterSetEditor({
    column,
    value,
    onApply,
    onClear,
}: FilterSetEditorProps) {
    const operators = OPERATORS_BY_TYPE[column.type] ?? [];
    const defaultOperator = defaultOperatorFor(column.type);

    // Seed the builder from the committed set, or one blank condition. Draft
    // values are raw strings (parsed on Apply). Seeded once at mount.
    const initialFilters =
        value?.filters && value.filters.length > 0
            ? value.filters.map((condition) => ({
                  field: column.field,
                  operator: condition.operator,
                  value: toRaw(condition),
              }))
            : [{ field: column.field, operator: defaultOperator, value: '' }];

    const {
        filters,
        operator,
        addFilter,
        updateFilter,
        removeFilter,
        setOperator,
    } = useFilterSetBuilder({
        initialOperator: value?.setOperator ?? FilterSetOperator.And,
        initialFilters,
    });

    // The committed values the box cannot show, by the id the builder gave each seeded condition.
    const [kept] = useState(
        () =>
            new Map(
                filters.flatMap((f, index) => {
                    const seed = value?.filters[index];

                    return seed && !showsValue(seed, column.type)
                        ? [[f.id, seed.value] as const]
                        : [];
                }),
            ),
    );
    // The seeded conditions edited since: they send what their box holds.
    const [edited, setEdited] = useState<ReadonlySet<string>>(new Set());
    const keptFor = (id: string) =>
        edited.has(id) || !kept.has(id) ? undefined : { value: kept.get(id) };

    const edit = (
        id: string,
        patch: { operator?: FilterOperator; value?: string },
    ) => {
        setEdited((current) => new Set(current).add(id));
        updateFilter(id, patch);
    };

    const apply = () => {
        const conditions = filters.flatMap((f) => {
            const held = keptFor(f.id);
            const raw = String(f.value ?? '');

            if (held) {
                return [{ operator: f.operator, value: held.value }];
            }

            return raw.trim() === ''
                ? []
                : [
                      {
                          operator: f.operator,
                          value: parseValue(raw, f.operator, column.type),
                      },
                  ];
        });

        onApply(
            conditions.length === 0
                ? undefined
                : { setOperator: operator, filters: conditions },
        );
    };

    const addRow = () =>
        addFilter({
            field: column.field,
            operator: defaultOperator,
            value: '',
        });

    // Never leave zero rows: removing the last one blanks it instead.
    const removeRow = (id: string) => {
        if (filters.length > 1) {
            removeFilter(id);
        } else {
            edit(id, { value: '' });
        }
    };

    return (
        <>
            <CardHeader className="border-b p-3">
                <Select
                    value={operator}
                    onValueChange={(next) =>
                        setOperator(next as FilterSetOperator)
                    }
                >
                    <SelectTrigger
                        size="sm"
                        className="w-full"
                        aria-label="Combine filters"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value={FilterSetOperator.And}>
                            Match all
                        </SelectItem>
                        <SelectItem value={FilterSetOperator.Or}>
                            Match any
                        </SelectItem>
                    </SelectContent>
                </Select>
            </CardHeader>

            <div className="flex flex-col gap-2 p-3">
                {filters.map((f, index) => (
                    <Fragment key={f.id}>
                        {index > 0 && <Separator />}
                        <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-1">
                                <Select
                                    value={f.operator}
                                    onValueChange={(next) =>
                                        edit(f.id, {
                                            operator: next as FilterOperator,
                                        })
                                    }
                                >
                                    <SelectTrigger
                                        size="sm"
                                        className="w-full"
                                        aria-label="Filter operator"
                                    >
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {operatorsFor(
                                            operators,
                                            f.operator,
                                        ).map((op) => (
                                            <SelectItem key={op} value={op}>
                                                {op}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 shrink-0"
                                    aria-label="Remove filter"
                                    onClick={() => removeRow(f.id)}
                                >
                                    <X className="size-3.5" />
                                </Button>
                            </div>

                            <FilterValueInput
                                type={column.type}
                                raw={String(f.value ?? '')}
                                placeholder={
                                    keptFor(f.id)
                                        ? describeValue(keptFor(f.id)?.value)
                                        : undefined
                                }
                                onChange={(raw) => edit(f.id, { value: raw })}
                                onSubmit={apply}
                            />
                        </div>
                    </Fragment>
                ))}

                <Button
                    variant="ghost"
                    size="sm"
                    className="justify-start"
                    onClick={addRow}
                >
                    <Plus className="size-3.5" /> Add filter
                </Button>
            </div>

            <CardFooter className="gap-2 border-t p-3">
                <Button
                    variant="ghost"
                    size="sm"
                    className="flex-1"
                    onClick={onClear}
                >
                    Clear
                </Button>
                <Button size="sm" className="flex-1" onClick={apply}>
                    Apply
                </Button>
            </CardFooter>
        </>
    );
}
