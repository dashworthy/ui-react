import { describe, expect, it } from 'vitest';
import {
  FILTER_OPERATORS,
  FILTER_SET_OPERATORS,
  FilterOperator,
  FilterSetOperator,
  SORT_OPERATORS,
  SortOperator,
} from './operators';

describe('operators mirror the PHP backed enums byte-for-byte', () => {
  it('FilterOperator values match FilterOperator.php', () => {
    expect(FILTER_OPERATORS).toEqual([
      'startsWith', 'contains', 'doesNotContain', 'endsWith',
      'equals', 'doesNotEquals', 'in', 'notIn', 'lt', 'lte', 'gt', 'gte',
    ]);
    // spot-check the one whose member name differs from its value
    expect(FilterOperator.DoesNotEqual).toBe('doesNotEquals');
  });

  it('FilterSetOperator values match FilterSetOperator.php', () => {
    expect(FILTER_SET_OPERATORS).toEqual(['and', 'or']);
    expect(FilterSetOperator.And).toBe('and');
  });

  it('SortOperator values match SortOperator.php', () => {
    expect(SORT_OPERATORS).toEqual(['asc', 'desc', 'none']);
    expect(SortOperator.None).toBe('none');
  });
});
