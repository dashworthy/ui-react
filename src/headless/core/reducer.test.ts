import { describe, expect, it } from 'vitest';
import { createFilter, createFilterSet } from './factory';
import { FilterOperator, FilterSetOperator } from './operators';
import {
  addFilterSet,
  addFilterToSet,
  clearFiltersInSet,
  removeFilterFromSet,
  removeFilterSet,
  setSetOperatorOnSet,
  updateFilterInSet,
  updateFilterSet,
} from './reducer';

// These tests verify runtime behavior (immutability, wire shape), not static
// field<->value correlation (that's covered by the `.test-d.ts` type tests), so
// pin TFields to the headless default. This keeps every collaborating core call
// in an expression unified on the same generic parameter.
type Fields = Record<string, unknown>;

const gen = (n: string) => () => n;

describe('filter set-level ops (immutable)', () => {
  it('addFilterToSet appends without mutating the input', () => {
    const set = createFilterSet<Fields>({}, gen('s'));
    const filter = createFilter<Fields>({ field: 'name', operator: FilterOperator.Contains, value: 'x' }, gen('f'));
    const next = addFilterToSet<Fields>(set, filter);
    expect(next.filters).toHaveLength(1);
    expect(set.filters).toHaveLength(0); // original untouched
    expect(next).not.toBe(set);
  });

  it('updateFilterInSet patches only the matching filter', () => {
    const filter = createFilter<Fields>({ field: 'name', operator: FilterOperator.Contains }, gen('f'));
    const set = addFilterToSet<Fields>(createFilterSet<Fields>({}, gen('s')), filter);
    const next = updateFilterInSet(set, 'f', { value: 'acme', operator: FilterOperator.Equals });
    expect(next.filters[0]).toMatchObject({ id: 'f', value: 'acme', operator: FilterOperator.Equals });
    expect(set.filters[0].value).toBeNull(); // original untouched
  });

  it('removeFilterFromSet drops by id', () => {
    const set = addFilterToSet<Fields>(createFilterSet<Fields>({}, gen('s')), createFilter<Fields>({ field: 'name', operator: FilterOperator.Contains }, gen('f')));
    expect(removeFilterFromSet(set, 'f').filters).toHaveLength(0);
  });

  it('clearFiltersInSet empties the filters', () => {
    const set = addFilterToSet<Fields>(createFilterSet<Fields>({}, gen('s')), createFilter<Fields>({ field: 'name', operator: FilterOperator.Contains }, gen('f')));
    expect(clearFiltersInSet(set).filters).toEqual([]);
  });

  it('setSetOperatorOnSet swaps the operator', () => {
    const set = createFilterSet<Fields>({}, gen('s'));
    expect(setSetOperatorOnSet(set, FilterSetOperator.Or).operator).toBe(FilterSetOperator.Or);
  });
});

describe('filter collection-level ops (immutable)', () => {
  it('addFilterSet appends a set', () => {
    const sets = addFilterSet<Fields>([], createFilterSet<Fields>({}, gen('s1')));
    expect(sets).toHaveLength(1);
    expect(sets[0].id).toBe('s1');
  });

  it('removeFilterSet drops by id', () => {
    const sets = addFilterSet<Fields>([], createFilterSet<Fields>({}, gen('s1')));
    expect(removeFilterSet(sets, 's1')).toEqual([]);
  });

  it('updateFilterSet applies a set-level op to the targeted set only', () => {
    const sets = addFilterSet<Fields>(addFilterSet<Fields>([], createFilterSet<Fields>({}, gen('s1'))), createFilterSet<Fields>({}, gen('s2')));
    const filter = createFilter<Fields>({ field: 'name', operator: FilterOperator.Contains }, gen('f'));
    const next = updateFilterSet(sets, 's2', (s) => addFilterToSet(s, filter));
    expect(next[0].filters).toHaveLength(0);
    expect(next[1].filters).toHaveLength(1);
  });
});
