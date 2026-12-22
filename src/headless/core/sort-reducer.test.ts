import { describe, expect, it } from 'vitest';
import { SortOperator } from './operators';
import { clearSorts, moveSort, removeSort, toggleSort, upsertSort } from './reducer';
import type { Sort } from './types';

const asc = (field: string): Sort => ({ field, operator: SortOperator.Asc });

describe('sort ops (keyed by field, immutable)', () => {
  it('upsertSort appends a new field but replaces an existing field in place', () => {
    const one = upsertSort<Record<string, unknown>>([], asc('name'));
    expect(one).toEqual([{ field: 'name', operator: 'asc' }]);

    const replaced = upsertSort(one, { field: 'name', operator: SortOperator.Desc });
    expect(replaced).toEqual([{ field: 'name', operator: 'desc' }]); // no duplicate
    expect(one[0].operator).toBe('asc'); // original untouched
  });

  it('toggleSort cycles absent -> asc -> desc -> removed', () => {
    let sorts = toggleSort<Record<string, unknown>>([], 'name');
    expect(sorts).toEqual([{ field: 'name', operator: 'asc' }]);
    sorts = toggleSort(sorts, 'name');
    expect(sorts).toEqual([{ field: 'name', operator: 'desc' }]);
    sorts = toggleSort(sorts, 'name');
    expect(sorts).toEqual([]);
  });

  it('removeSort drops by field', () => {
    expect(removeSort([asc('name'), asc('id')], 'name')).toEqual([{ field: 'id', operator: 'asc' }]);
  });

  it('moveSort changes precedence', () => {
    const sorts = [asc('name'), asc('id'), asc('created_at')];
    expect(moveSort(sorts, 'created_at', 0).map((s) => s.field)).toEqual(['created_at', 'name', 'id']);
  });

  it('moveSort clamps out-of-range indices and no-ops unknown fields', () => {
    const sorts = [asc('name'), asc('id')];
    expect(moveSort(sorts, 'name', 99).map((s) => s.field)).toEqual(['id', 'name']);
    expect(moveSort(sorts, 'nope', 0)).toEqual(sorts);
  });

  it('clearSorts empties the list', () => {
    expect(clearSorts()).toEqual([]);
  });
});
