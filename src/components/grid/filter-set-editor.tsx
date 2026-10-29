import { Plus, X } from 'lucide-react';
import { Fragment } from 'react';
import {
    defaultOperatorFor,
    OPERATORS_BY_TYPE,
} from '../../lib/grid/filter-operators';
import { parseValue, toRaw } from '../../lib/grid/filter-value';
import type { ColumnFilterSet, GridColumnSchema } from '../../lib/grid/types';
import { Button } from '../button';
import { CardFooter, CardHeader } from '../card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../select';
import { Separator } from '../separator';
import { FilterValueInput } from './filter-value-input';
import {
    FilterSetOperator,
    useFilterSetBuilder,
} from '@dashworthy/visualizations-react';
import type { FilterOperator } from '@dashworthy/visualizations-react';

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

    const apply = () => {
        const conditions = filters
            .filter((f) => String(f.value ?? '').trim() !== '')
            .map((f) => ({
                operator: f.operator,
                value: parseValue(
                    String(f.value ?? ''),
                    f.operator,
                    column.type,
                ),
            }));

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
            updateFilter(id, { value: '' });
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
                                        updateFilter(f.id, {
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
                                        {operators.map((op) => (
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
                                onChange={(raw) =>
                                    updateFilter(f.id, { value: raw })
                                }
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
