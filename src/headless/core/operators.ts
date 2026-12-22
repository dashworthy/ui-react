export enum FilterOperator {
  StartsWith = 'startsWith',
  Contains = 'contains',
  DoesNotContain = 'doesNotContain',
  EndsWith = 'endsWith',
  Equals = 'equals',
  DoesNotEqual = 'doesNotEquals',
  In = 'in',
  NotIn = 'notIn',
  LessThan = 'lt',
  LessThanOrEqualTo = 'lte',
  GreaterThan = 'gt',
  GreaterThanOrEqualTo = 'gte',
}

export enum FilterSetOperator {
  And = 'and',
  Or = 'or',
}

export enum SortOperator {
  Asc = 'asc',
  Desc = 'desc',
  None = 'none',
}

export const FILTER_OPERATORS: FilterOperator[] = Object.values(FilterOperator);
export const FILTER_SET_OPERATORS: FilterSetOperator[] = Object.values(FilterSetOperator);
export const SORT_OPERATORS: SortOperator[] = Object.values(SortOperator);
