import { describe, expect, it } from 'vitest';
import { createFilter, createFilterSet } from './factory';
import { FilterOperator, FilterSetOperator, SortOperator } from './operators';
import { addFilterToSet, updateFilterInSet } from './reducer';
import { serializeFilterSet, serializeFilterSets, serializeSorts } from './serialize';

// Runtime wire-shape tests only (static field<->value correlation is covered by
// the `.test-d.ts` type tests), so pin TFields to the headless default. This keeps
// every collaborating core call in an expression unified on the same generic
// parameter — see reducer.test.ts for the same pattern.
type Fields = Record<string, unknown>;

const gen = (n: string) => () => n;

describe('filter serialization strips ids and matches the PHP wire shape', () => {
  it('serializeFilterSet emits { filters, filter_set_operator } with no ids', () => {
    const set = addFilterToSet<Fields>(
      createFilterSet<Fields>({ operator: FilterSetOperator.And }, gen('s')),
      createFilter<Fields>({ field: 'column_users.name', operator: FilterOperator.Contains, value: 'acme' }, gen('f')),
    );
    expect(serializeFilterSet(set)).toEqual({
      filter_set_operator: 'and',
      filters: [{ field: 'column_users.name', value: 'acme', filter_operator: 'contains' }],
    });
  });

  it('serializeFilterSets matches the backend contract fixture', () => {
    const setA = addFilterToSet<Fields>(
      createFilterSet<Fields>({ operator: FilterSetOperator.And }, gen('sa')),
      createFilter<Fields>({ field: 'column_users.name', operator: FilterOperator.Contains, value: 'acme' }, gen('fa')),
    );
    const setB = addFilterToSet<Fields>(
      createFilterSet<Fields>({ operator: FilterSetOperator.Or }, gen('sb')),
      createFilter<Fields>({ field: 'column_users.id', operator: FilterOperator.In, value: [1, 2, 3] }, gen('fb')),
    );
    // Exact shape produced by FilterData/FilterSetData::toArray() on the PHP side.
    expect(serializeFilterSets([setA, setB])).toEqual({
      filter_sets: [
        { filter_set_operator: 'and', filters: [{ field: 'column_users.name', value: 'acme', filter_operator: 'contains' }] },
        { filter_set_operator: 'or', filters: [{ field: 'column_users.id', value: [1, 2, 3], filter_operator: 'in' }] },
      ],
    });
  });

  it('serializeFilterSet coalesces a runtime-undefined value to null (JSON.stringify would otherwise drop the key and trip the backend\'s `present` rule)', () => {
    const set = updateFilterInSet<Fields>(
      addFilterToSet<Fields>(
        createFilterSet<Fields>({ operator: FilterSetOperator.And }, gen('s')),
        createFilter<Fields>({ field: 'column_users.name', operator: FilterOperator.Contains, value: 'acme' }, gen('f')),
      ),
      'f',
      { value: undefined },
    );
    expect(serializeFilterSet(set)).toEqual({
      filter_set_operator: 'and',
      filters: [{ field: 'column_users.name', value: null, filter_operator: 'contains' }],
    });
  });
});

describe('sort serialization', () => {
  it('serializeSorts renames operator -> sort_operator and preserves precedence', () => {
    expect(
      serializeSorts([
        { field: 'column_users.created_at', operator: SortOperator.Desc },
        { field: 'column_users.name', operator: SortOperator.Asc },
      ]),
    ).toEqual({
      sorts: [
        { field: 'column_users.created_at', sort_operator: 'desc' },
        { field: 'column_users.name', sort_operator: 'asc' },
      ],
    });
  });

  it('serializeSorts drops none entries (never emits invalid ORDER BY ... none)', () => {
    expect(
      serializeSorts([
        { field: 'a', operator: SortOperator.None },
        { field: 'b', operator: SortOperator.Asc },
      ]),
    ).toEqual({ sorts: [{ field: 'b', sort_operator: 'asc' }] });
  });
});
