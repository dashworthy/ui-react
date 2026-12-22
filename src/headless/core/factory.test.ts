import { describe, expect, it } from 'vitest';
import { FilterOperator, FilterSetOperator, SortOperator } from './operators';
import { createFilter, createFilterSet, createSort } from './factory';

describe('factory', () => {
  it('createFilter auto-assigns an id and defaults an unset value to null', () => {
    const filter = createFilter({ field: 'name', operator: FilterOperator.Contains });
    expect(filter.id).toEqual(expect.any(String));
    expect(filter.id.length).toBeGreaterThan(0);
    expect(filter.value).toBeNull();
    expect(filter.field).toBe('name');
    expect(filter.operator).toBe(FilterOperator.Contains);
  });

  it('createFilter uses an injected id generator', () => {
    const filter = createFilter({ field: 'name', operator: FilterOperator.Equals, value: 'a' }, () => 'fixed-id');
    expect(filter.id).toBe('fixed-id');
    expect(filter.value).toBe('a');
  });

  it('createFilterSet defaults to the AND operator with no filters', () => {
    const set = createFilterSet({}, () => 'set-1');
    expect(set).toEqual({ id: 'set-1', operator: FilterSetOperator.And, filters: [] });
  });

  it('createSort carries no id', () => {
    const sort = createSort({ field: 'created_at', operator: SortOperator.Desc });
    expect(sort).toEqual({ field: 'created_at', operator: SortOperator.Desc });
    expect('id' in sort).toBe(false);
  });
});
