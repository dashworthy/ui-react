import { describe, expect, it } from 'vitest';
import * as api from './headless';

describe('public API surface', () => {
  it('exports the three hooks', () => {
    expect(typeof api.useFilterSetBuilder).toBe('function');
    expect(typeof api.useFilterSetManager).toBe('function');
    expect(typeof api.useSortManager).toBe('function');
  });

  it('exports the operator enums and value arrays', () => {
    expect(api.FilterOperator.Contains).toBe('contains');
    expect(api.FilterSetOperator.Or).toBe('or');
    expect(api.SortOperator.Desc).toBe('desc');
    expect(api.FILTER_OPERATORS).toContain('gte');
    expect(api.SORT_OPERATORS).toEqual(['asc', 'desc', 'none']);
  });

  it('exports the pure helpers', () => {
    expect(typeof api.serializeFilterSets).toBe('function');
    expect(typeof api.serializeSorts).toBe('function');
    expect(typeof api.createFilter).toBe('function');
    expect(typeof api.createFilterSet).toBe('function');
    expect(typeof api.createSort).toBe('function');
  });

  it('exports exactly the public values', () => {
    expect(Object.keys(api).sort()).toEqual([
      'FILTER_OPERATORS',
      'FILTER_SET_OPERATORS',
      'FilterOperator',
      'FilterSetOperator',
      'SORT_OPERATORS',
      'SortOperator',
      'createFilter',
      'createFilterSet',
      'createSort',
      'serializeFilter',
      'serializeFilterSet',
      'serializeFilterSets',
      'serializeSorts',
      'useFilterSetBuilder',
      'useFilterSetManager',
      'useSortManager',
    ]);
  });
});
