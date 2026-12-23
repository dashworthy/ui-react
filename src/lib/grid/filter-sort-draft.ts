import {
    FilterOperator,
    FilterSetOperator,
} from '../../headless';
import type { FilterSetPayload } from '../../headless';
import { FLOATING_OPERATORS, isFloatingField } from './filter-set-ownership';
import { OPERATORS_BY_TYPE } from './filter-operators';
import { showsValue, toRaw, valueOfRaw } from './filter-value';
import { hasRangeValue } from './floating-range-format';
import type { FloatingRangeValue } from './floating-range-format';
import { floatingValueOf, MAX_RELATIVE_DAYS, parseRelativeDays, savedRangeOf } from './saved-state';
import type { ColumnType, GridSchema } from './types';

/**
 * The Advanced builder's draft: what the person is editing before Apply.
 * Values are raw strings, parsed by the field's type only when the draft is
 * turned back into filter sets. A floating field's `≥`/`≤` pair in an AND set
 * is one `range` condition, edited with the sidebar's picker; anywhere else a
 * floating comparison is an ordinary condition.
 */
export type DraftFilterCondition = {
    id: string;
    kind: 'filter';
    field: string;
    operator: FilterOperator | null;
    raw: string;
    /**
     * The committed value, when the text box cannot show it (see
     * `showsValue`), such as a quick filter's `[null]`: sent again as it was,
     * and complete, until the condition is edited, which drops it.
     */
    kept?: { value: unknown };
};

export type DraftRangeCondition = {
    id: string;
    kind: 'range';
    field: string;
    value: FloatingRangeValue;
};

export type DraftCondition = DraftFilterCondition | DraftRangeCondition;

export type DraftSet = {
    id: string;
    match: FilterSetOperator;
    conditions: DraftCondition[];
};

export type ConditionPatch = Partial<{
    field: string;
    operator: FilterOperator | null;
    raw: string;
    value: FloatingRangeValue;
}>;

/** A filter field's type: a column type, or `floating` for a floating (date) field. */
export type FilterFieldType = ColumnType | 'floating';

/** A field the builder offers: a filterable column, or a floating (date) field. */
export type FilterField = {
    field: string;
    header: string;
    type: FilterFieldType;
    operators: FilterOperator[];
};

type Schema = Pick<GridSchema, 'columns' | 'floating_filters'>;

let lastId = 0;

/** A draft id: only needs to be unique within the page, as React keys. */
function createId(): string {
    lastId += 1;

    return `draft-${lastId}`;
}

export function filterFieldsOf(schema: Schema): FilterField[] {
    return [
        ...schema.columns.flatMap((column) => {
            const operators = OPERATORS_BY_TYPE[column.type];

            return column.is_filterable && operators
                ? [{ field: column.field, header: column.header, type: column.type, operators }]
                : [];
        }),
        ...schema.floating_filters.map((filter) => ({
            field: filter.field,
            header: filter.header,
            type: 'floating' as const,
            operators: FLOATING_OPERATORS,
        })),
    ];
}

function blankCondition(makeId: () => string): DraftFilterCondition {
    return { id: makeId(), kind: 'filter', field: '', operator: null, raw: '' };
}

/** The range a floating field's filters in an AND set make, when they are only one `≥` and/or one `≤`. */
function rangeIn(set: FilterSetPayload, field: string): FloatingRangeValue | null {
    const own = set.filters.filter((filter) => filter.field === field);
    const operators = own.map((filter) => filter.filter_operator);
    const isPair =
        operators.every(
            (operator) =>
                operator === FilterOperator.GreaterThanOrEqualTo ||
                operator === FilterOperator.LessThanOrEqualTo,
        ) && new Set(operators).size === operators.length;

    if (!isPair) {
        return null;
    }

    const bound = (operator: FilterOperator) =>
        own.find((filter) => filter.filter_operator === operator)?.value as string | undefined;

    return floatingValueOf({
        field,
        from: bound(FilterOperator.GreaterThanOrEqualTo),
        to: bound(FilterOperator.LessThanOrEqualTo),
    });
}

/**
 * The draft for a grid's filter sets, in their order. Given the schema, a
 * condition whose value its text box cannot show keeps that value (`kept`).
 */
export function draftOf(sets: FilterSetPayload[], makeId: () => string = createId, schema?: Schema): DraftSet[] {
    const types = new Map((schema?.columns ?? []).map((column) => [column.field, column.type]));

    return sets.map((set) => {
        const folded = new Set<string>();
        const conditions: DraftCondition[] = [];

        for (const filter of set.filters) {
            if (folded.has(filter.field)) {
                continue;
            }

            const range =
                set.filter_set_operator === FilterSetOperator.And && isFloatingField(filter.field)
                    ? rangeIn(set, filter.field)
                    : null;

            if (range) {
                folded.add(filter.field);
                conditions.push({ id: makeId(), kind: 'range', field: filter.field, value: range });

                continue;
            }

            const committed = { operator: filter.filter_operator, value: filter.value };

            conditions.push({
                id: makeId(),
                kind: 'filter',
                field: filter.field,
                operator: filter.filter_operator,
                raw: toRaw(committed),
                ...(schema && !showsValue(committed, types.get(filter.field)) ? { kept: { value: filter.value } } : {}),
            });
        }

        return { id: makeId(), match: set.filter_set_operator, conditions };
    });
}

/** The filter sets a draft stands for. Incomplete conditions, and sets left empty, are left out. */
export function filterSetsOf(draft: DraftSet[], schema: Schema): FilterSetPayload[] {
    const types = new Map(schema.columns.map((column) => [column.field, column.type]));

    return draft.flatMap((set) => {
        const filters = set.conditions.flatMap((condition): FilterSetPayload['filters'] => {
            if (condition.kind === 'range') {
                const range = savedRangeOf(condition.field, condition.value);

                return [
                    ...(range.from
                        ? [{ field: condition.field, value: range.from, filter_operator: FilterOperator.GreaterThanOrEqualTo }]
                        : []),
                    ...(range.to
                        ? [{ field: condition.field, value: range.to, filter_operator: FilterOperator.LessThanOrEqualTo }]
                        : []),
                ];
            }

            if (condition.kept && condition.field && condition.operator) {
                return [{ field: condition.field, value: condition.kept.value, filter_operator: condition.operator }];
            }

            if (!condition.field || !condition.operator || condition.raw.trim() === '') {
                return [];
            }

            return [
                {
                    field: condition.field,
                    value: valueOfRaw(condition.raw, condition.operator, types.get(condition.field)),
                    filter_operator: condition.operator,
                },
            ];
        });

        return filters.length > 0 ? [{ filters, filter_set_operator: set.match }] : [];
    });
}

function mapSet(draft: DraftSet[], setId: string, change: (set: DraftSet) => DraftSet | null): DraftSet[] {
    return draft.flatMap((set) => {
        if (set.id !== setId) {
            return [set];
        }

        const next = change(set);

        return next && next.conditions.length > 0 ? [next] : [];
    });
}

export function addSet(draft: DraftSet[], makeId: () => string = createId): DraftSet[] {
    return [...draft, { id: makeId(), match: FilterSetOperator.And, conditions: [blankCondition(makeId)] }];
}

export function removeSet(draft: DraftSet[], setId: string): DraftSet[] {
    return draft.filter((set) => set.id !== setId);
}

export function addCondition(draft: DraftSet[], setId: string, makeId: () => string = createId): DraftSet[] {
    return mapSet(draft, setId, (set) => ({ ...set, conditions: [...set.conditions, blankCondition(makeId)] }));
}

/** Adds an empty date range for `field`; only an AND set can hold one, so an OR set is left as it is. */
export function addRange(draft: DraftSet[], setId: string, field: string, makeId: () => string = createId): DraftSet[] {
    return mapSet(draft, setId, (set) =>
        set.match === FilterSetOperator.And
            ? { ...set, conditions: [...set.conditions, { id: makeId(), kind: 'range', field, value: {} }] }
            : set,
    );
}

/** Removes a condition; a set left with none is removed with it. */
export function removeCondition(draft: DraftSet[], setId: string, conditionId: string): DraftSet[] {
    return mapSet(draft, setId, (set) => ({
        ...set,
        conditions: set.conditions.filter((condition) => condition.id !== conditionId),
    }));
}

/**
 * Sets how a set's conditions combine. A range only means "between" when its
 * two bounds are AND-ed, so a set holding one stays AND (the same draft back).
 */
export function setMatch(draft: DraftSet[], setId: string, match: FilterSetOperator): DraftSet[] {
    const set = draft.find((candidate) => candidate.id === setId);

    if (!set || (match === FilterSetOperator.Or && set.conditions.some((c) => c.kind === 'range'))) {
        return draft;
    }

    return mapSet(draft, setId, (current) => ({ ...current, match }));
}

/**
 * Patches one condition. Moving a condition to a field that does not take its
 * operator clears the operator (pass `schema` for that check).
 */
export function updateCondition(
    draft: DraftSet[],
    setId: string,
    conditionId: string,
    patch: ConditionPatch,
    schema?: Schema,
): DraftSet[] {
    const operatorsOf = schema
        ? new Map(filterFieldsOf(schema).map((field) => [field.field, field.operators]))
        : null;

    return mapSet(draft, setId, (set) => ({
        ...set,
        conditions: set.conditions.map((condition): DraftCondition => {
            if (condition.id !== conditionId) {
                return condition;
            }

            if (condition.kind === 'range') {
                return { ...condition, ...(patch.value ? { value: patch.value } : {}) };
            }

            // An edit drops a kept value: the condition now sends what its box holds.
            const { kept: _kept, ...edited } = condition;
            const next: DraftFilterCondition = {
                ...edited,
                ...(patch.field !== undefined ? { field: patch.field } : {}),
                ...(patch.operator !== undefined ? { operator: patch.operator } : {}),
                ...(patch.raw !== undefined ? { raw: patch.raw } : {}),
            };

            if (
                operatorsOf &&
                patch.field !== undefined &&
                next.operator &&
                !(operatorsOf.get(next.field) ?? []).includes(next.operator)
            ) {
                next.operator = null;
            }

            return next;
        }),
    }));
}

function isRollingDays(days: number | null): boolean {
    return days !== null && days >= 1 && days <= MAX_RELATIVE_DAYS;
}

/**
 * The conditions Apply waits on: a filter without a field, operator or value,
 * or an empty range. A condition that keeps its committed value is complete.
 */
export function incompleteConditionIds(draft: DraftSet[]): Set<string> {
    return new Set(
        draft.flatMap((set) =>
            set.conditions
                .filter((condition) =>
                    condition.kind === 'range'
                        ? !hasRangeValue(condition.value)
                        : condition.kept
                          ? !condition.field || !condition.operator
                          : !condition.field ||
                            !condition.operator ||
                            condition.raw.trim() === '' ||
                            // A rolling value is 1 to MAX_RELATIVE_DAYS days; "-" (still being typed) is none.
                            (isFloatingField(condition.field) &&
                                condition.raw.startsWith('-') &&
                                !isRollingDays(parseRelativeDays(condition.raw))),
                )
                .map((condition) => condition.id),
        ),
    );
}
