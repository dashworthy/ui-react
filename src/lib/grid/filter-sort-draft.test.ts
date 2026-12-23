import {
    FilterOperator,
    FilterSetOperator,
} from '../../headless';
import type { FilterSetPayload } from '../../headless';
import { describe, expect, it } from 'vitest';
import {
    addCondition,
    addRange,
    addSet,
    draftOf,
    filterSetsOf,
    incompleteConditionIds,
    removeCondition,
    setMatch,
    updateCondition,
} from './filter-sort-draft';
import type { DraftSet } from './filter-sort-draft';
import type { GridSchema } from './types';

const CREATED = 'floating_filter_Created At';

const schema: Pick<GridSchema, 'columns' | 'floating_filters'> = {
    columns: [
        {
            field: 'column_name',
            header: 'Name',
            type: 'text',
            pin: 'none',
            is_row_key: false,
            is_sortable: true,
            is_filterable: true,
            is_hidden: false,
            meta: {},
        },
        {
            field: 'column_logins',
            header: 'Logins',
            type: 'number',
            pin: 'none',
            is_row_key: false,
            is_sortable: true,
            is_filterable: true,
            is_hidden: false,
            meta: {},
        },
    ],
    floating_filters: [
        { field: CREATED, header: 'Created At', type: 'date_range', meta: {} },
    ],
};

let next = 0;
const id = () => `id-${++next}`;

/** A draft with its ids blanked, to compare shapes. */
const shape = (sets: DraftSet[]) =>
    sets.map(({ id: _set, conditions, ...set }) => ({
        ...set,
        conditions: conditions.map(({ id: _condition, ...condition }) => condition),
    }));

describe('draftOf', () => {
    it('reads each filter as a condition with a raw value, and keeps set order and match', () => {
        const sets: FilterSetPayload[] = [
            {
                filter_set_operator: FilterSetOperator.Or,
                filters: [
                    { field: 'column_name', value: 'Ada', filter_operator: FilterOperator.Contains },
                    { field: 'column_logins', value: 10, filter_operator: FilterOperator.GreaterThan },
                ],
            },
        ];

        expect(shape(draftOf(sets, id))).toEqual([
            {
                match: FilterSetOperator.Or,
                conditions: [
                    { kind: 'filter', field: 'column_name', operator: FilterOperator.Contains, raw: 'Ada' },
                    { kind: 'filter', field: 'column_logins', operator: FilterOperator.GreaterThan, raw: '10' },
                ],
            },
        ]);
    });

    it("folds a floating field's ≥/≤ pair in an AND set into one range condition", () => {
        const sets: FilterSetPayload[] = [
            {
                filter_set_operator: FilterSetOperator.And,
                filters: [
                    { field: CREATED, value: '2026-10-01', filter_operator: FilterOperator.GreaterThanOrEqualTo },
                    { field: 'column_name', value: 'Ada', filter_operator: FilterOperator.Contains },
                    { field: CREATED, value: '2026-10-23', filter_operator: FilterOperator.LessThanOrEqualTo },
                ],
            },
        ];

        expect(shape(draftOf(sets, id))[0].conditions).toEqual([
            { kind: 'range', field: CREATED, value: { from: '2026-10-01', to: '2026-10-23' } },
            { kind: 'filter', field: 'column_name', operator: FilterOperator.Contains, raw: 'Ada' },
        ]);
    });

    it('reads a lone rolling lower bound in an AND set as a range of days', () => {
        const sets: FilterSetPayload[] = [
            {
                filter_set_operator: FilterSetOperator.And,
                filters: [{ field: CREATED, value: '-7 days', filter_operator: FilterOperator.GreaterThanOrEqualTo }],
            },
        ];

        expect(shape(draftOf(sets, id))[0].conditions).toEqual([
            { kind: 'range', field: CREATED, value: { days: 7 } },
        ]);
    });

    it('keeps floating comparisons in an OR set as plain conditions', () => {
        const sets: FilterSetPayload[] = [
            {
                filter_set_operator: FilterSetOperator.Or,
                filters: [
                    { field: CREATED, value: '-7 days', filter_operator: FilterOperator.GreaterThanOrEqualTo },
                    { field: CREATED, value: '2026-01-01', filter_operator: FilterOperator.LessThanOrEqualTo },
                ],
            },
        ];

        expect(shape(draftOf(sets, id))[0].conditions.map((c) => c.kind)).toEqual(['filter', 'filter']);
    });
});

describe('filterSetsOf', () => {
    it('round-trips what draftOf read', () => {
        const sets: FilterSetPayload[] = [
            {
                filter_set_operator: FilterSetOperator.Or,
                filters: [
                    { field: 'column_name', value: 'Ada', filter_operator: FilterOperator.Contains },
                    { field: 'column_logins', value: 10, filter_operator: FilterOperator.GreaterThan },
                    { field: CREATED, value: '-30 days', filter_operator: FilterOperator.GreaterThanOrEqualTo },
                ],
            },
            {
                filter_set_operator: FilterSetOperator.And,
                filters: [
                    { field: CREATED, value: '2026-10-01', filter_operator: FilterOperator.GreaterThanOrEqualTo },
                    { field: CREATED, value: '2026-10-23', filter_operator: FilterOperator.LessThanOrEqualTo },
                ],
            },
        ];

        expect(filterSetsOf(draftOf(sets, id), schema)).toEqual(sets);
    });

    it("parses raw values by the field's type, and keeps floating values as written", () => {
        let draft = addSet([], id);
        const setId = draft[0].id;

        draft = updateCondition(draft, setId, draft[0].conditions[0].id, {
            field: 'column_logins',
            operator: FilterOperator.GreaterThan,
            raw: '10',
        });
        draft = addCondition(draft, setId, id);
        draft = updateCondition(draft, setId, draft[0].conditions[1].id, {
            field: CREATED,
            operator: FilterOperator.LessThan,
            raw: '-3 days',
        });

        expect(filterSetsOf(draft, schema)).toEqual([
            {
                filter_set_operator: FilterSetOperator.And,
                filters: [
                    { field: 'column_logins', value: 10, filter_operator: FilterOperator.GreaterThan },
                    { field: CREATED, value: '-3 days', filter_operator: FilterOperator.LessThan },
                ],
            },
        ]);
    });
});

describe('editing', () => {
    it('adds a set with one blank condition, and removes a set with its last condition', () => {
        const draft = addSet([], id);

        expect(shape(draft)).toEqual([
            { match: FilterSetOperator.And, conditions: [{ kind: 'filter', field: '', operator: null, raw: '' }] },
        ]);
        expect(removeCondition(draft, draft[0].id, draft[0].conditions[0].id)).toEqual([]);
    });

    it('adds a range to an AND set, and will not switch a set holding a range to OR', () => {
        let draft = addSet([], id);

        draft = addRange(draft, draft[0].id, CREATED, id);

        expect(draft[0].conditions[1]).toMatchObject({ kind: 'range', field: CREATED, value: {} });
        expect(setMatch(draft, draft[0].id, FilterSetOperator.Or)).toBe(draft);
    });

    it('resets the operator when a condition moves to a field that does not take it', () => {
        let draft = addSet([], id);
        const [set] = draft;

        draft = updateCondition(draft, set.id, set.conditions[0].id, {
            field: 'column_name',
            operator: FilterOperator.Contains,
        });
        draft = updateCondition(draft, set.id, set.conditions[0].id, { field: 'column_logins' }, schema);

        expect(draft[0].conditions[0]).toMatchObject({ field: 'column_logins', operator: null });
    });
});

describe('incompleteConditionIds', () => {
    it('lists conditions missing a field, operator or value, and empty ranges', () => {
        let draft = addSet([], id);
        const setId = draft[0].id;

        draft = addRange(draft, setId, CREATED, id);

        const [blank, range] = draft[0].conditions;

        expect(incompleteConditionIds(draft)).toEqual(new Set([blank.id, range.id]));

        draft = updateCondition(draft, setId, blank.id, {
            field: 'column_name',
            operator: FilterOperator.Contains,
            raw: 'Ada',
        });
        draft = updateCondition(draft, setId, range.id, { value: { days: 7 } });

        expect(incompleteConditionIds(draft).size).toBe(0);
    });

    it.each(['-0 days', '-3651 days', '-'])('counts the rolling value %j as incomplete: days run from 1 to 3650', (raw) => {
        let draft = addSet([], id);
        const [set] = draft;

        draft = updateCondition(draft, set.id, set.conditions[0].id, {
            field: CREATED,
            operator: FilterOperator.GreaterThanOrEqualTo,
            raw,
        });

        expect(incompleteConditionIds(draft).size).toBe(1);
    });
});

describe('a committed value the text box cannot show', () => {
    const chipSchema: Pick<GridSchema, 'columns' | 'floating_filters'> = {
        columns: [
            ...schema.columns,
            {
                field: 'column_role',
                header: 'Role',
                type: 'chip',
                pin: 'none',
                is_row_key: false,
                is_sortable: true,
                is_filterable: true,
                is_hidden: false,
                meta: {},
            },
        ],
        floating_filters: schema.floating_filters,
    };
    const noRole: FilterSetPayload[] = [
        {
            filter_set_operator: FilterSetOperator.And,
            filters: [{ field: 'column_role', value: [null], filter_operator: FilterOperator.In }],
        },
    ];
    const anyRole: FilterSetPayload[] = [
        {
            filter_set_operator: FilterSetOperator.And,
            filters: [{ field: 'column_role', value: [null], filter_operator: FilterOperator.NotIn }],
        },
    ];

    it('is kept on its untouched condition, sent again as it was, and counts as complete', () => {
        for (const sets of [noRole, anyRole]) {
            const draft = draftOf(sets, id, chipSchema);

            expect(draft[0].conditions[0]).toEqual(expect.objectContaining({ raw: '', kept: { value: [null] } }));
            expect(incompleteConditionIds(draft)).toEqual(new Set());
            expect(filterSetsOf(draft, chipSchema)).toEqual(sets);
        }
    });

    it('is dropped once the condition is edited: its value, operator or field', () => {
        const draft = draftOf(noRole, id, chipSchema);
        const [set] = draft;
        const [condition] = set.conditions;

        expect(filterSetsOf(updateCondition(draft, set.id, condition.id, { raw: 'admin' }, chipSchema), chipSchema)).toEqual([
            {
                filter_set_operator: FilterSetOperator.And,
                filters: [{ field: 'column_role', value: ['admin'], filter_operator: FilterOperator.In }],
            },
        ]);

        const reopered = updateCondition(draft, set.id, condition.id, { operator: FilterOperator.Equals }, chipSchema);

        expect(incompleteConditionIds(reopered)).toEqual(new Set([condition.id]));
        expect(filterSetsOf(reopered, chipSchema)).toEqual([]);

        const moved = updateCondition(draft, set.id, condition.id, { field: 'column_name' }, chipSchema);

        expect(incompleteConditionIds(moved)).toEqual(new Set([condition.id]));
    });

    it('is not kept for a value the box shows, nor without the schema', () => {
        const admin: FilterSetPayload[] = [
            {
                filter_set_operator: FilterSetOperator.And,
                filters: [{ field: 'column_role', value: ['admin'], filter_operator: FilterOperator.In }],
            },
        ];

        expect(draftOf(admin, id, chipSchema)[0].conditions[0]).not.toHaveProperty('kept');
        expect(draftOf(noRole, id)[0].conditions[0]).not.toHaveProperty('kept');
    });
});
