import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FilterOperator, FilterSetOperator } from '../core/operators';
import { useFilterSetBuilder } from './useFilterSetBuilder';

let seq = 0;
const deterministicId = () => `id-${(seq += 1)}`;

describe('useFilterSetBuilder', () => {
  it('adds a filter, returns its id, and serializes to the wire shape', () => {
    seq = 0;
    const { result } = renderHook(() => useFilterSetBuilder({ generateId: deterministicId }));

    let filterId = '';
    act(() => {
      filterId = result.current.addFilter({ field: 'name', operator: FilterOperator.Contains, value: 'acme' });
    });

    expect(filterId).toBe('id-2'); // id-1 was the initial set
    expect(result.current.filters).toHaveLength(1);
    expect(result.current.toPayload()).toEqual({
      filter_set_operator: 'and',
      filters: [{ field: 'name', value: 'acme', filter_operator: 'contains' }],
    });
  });

  it('updates and removes a filter by id, and toggles the set operator', () => {
    seq = 0;
    const { result } = renderHook(() => useFilterSetBuilder({ generateId: deterministicId }));

    let id = '';
    act(() => {
      id = result.current.addFilter({ field: 'name', operator: FilterOperator.Contains });
    });
    act(() => {
      result.current.updateFilter(id, { value: 'zzz', operator: FilterOperator.Equals });
      result.current.setOperator(FilterSetOperator.Or);
    });
    expect(result.current.toPayload()).toEqual({
      filter_set_operator: 'or',
      filters: [{ field: 'name', value: 'zzz', filter_operator: 'equals' }],
    });

    act(() => {
      result.current.removeFilter(id);
    });
    expect(result.current.filters).toEqual([]);
  });

  it('reset restores the initial filters', () => {
    seq = 0;
    const { result } = renderHook(() =>
      useFilterSetBuilder({
        generateId: deterministicId,
        initialFilters: [{ field: 'name', operator: FilterOperator.Contains, value: 'seed' }],
      }),
    );
    act(() => {
      result.current.clearFilters();
    });
    expect(result.current.filters).toHaveLength(0);
    act(() => {
      result.current.reset();
    });
    expect(result.current.filters).toHaveLength(1);
    expect(result.current.filters[0].value).toBe('seed');
  });
});
