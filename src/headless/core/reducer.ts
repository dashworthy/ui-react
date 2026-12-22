import { SortOperator } from './operators';
import type { FilterSetOperator } from './operators';
import type { FieldKey, Filter, FilterSet, Sort } from './types';

export type FilterPatch<TFields extends object> = Partial<Pick<Filter<TFields>, 'field' | 'operator' | 'value'>>;

// ---- filter set-level (operate on one FilterSet) ----
export function addFilterToSet<TFields extends object>(set: FilterSet<TFields>, filter: Filter<TFields>): FilterSet<TFields> {
  return { ...set, filters: [...set.filters, filter] };
}

export function updateFilterInSet<TFields extends object>(
  set: FilterSet<TFields>,
  filterId: string,
  patch: FilterPatch<TFields>,
): FilterSet<TFields> {
  return {
    ...set,
    filters: set.filters.map((f): Filter<TFields> => (f.id === filterId ? { ...f, ...patch } : f)),
  };
}

export function removeFilterFromSet<TFields extends object>(set: FilterSet<TFields>, filterId: string): FilterSet<TFields> {
  return { ...set, filters: set.filters.filter((f) => f.id !== filterId) };
}

export function clearFiltersInSet<TFields extends object>(set: FilterSet<TFields>): FilterSet<TFields> {
  return { ...set, filters: [] };
}

export function setSetOperatorOnSet<TFields extends object>(set: FilterSet<TFields>, operator: FilterSetOperator): FilterSet<TFields> {
  return { ...set, operator };
}

// ---- filter collection-level (operate on FilterSet[]) ----
export function addFilterSet<TFields extends object>(sets: FilterSet<TFields>[], set: FilterSet<TFields>): FilterSet<TFields>[] {
  return [...sets, set];
}

export function removeFilterSet<TFields extends object>(sets: FilterSet<TFields>[], setId: string): FilterSet<TFields>[] {
  return sets.filter((s) => s.id !== setId);
}

export function updateFilterSet<TFields extends object>(
  sets: FilterSet<TFields>[],
  setId: string,
  updater: (set: FilterSet<TFields>) => FilterSet<TFields>,
): FilterSet<TFields>[] {
  return sets.map((s) => (s.id === setId ? updater(s) : s));
}

// ---- sort-level (operate on Sort[]; keyed by field, no id) ----
export function upsertSort<TFields extends object>(sorts: Sort<TFields>[], sort: Sort<TFields>): Sort<TFields>[] {
  const exists = sorts.some((s) => s.field === sort.field);
  return exists ? sorts.map((s) => (s.field === sort.field ? sort : s)) : [...sorts, sort];
}

export function toggleSort<TFields extends object>(sorts: Sort<TFields>[], field: FieldKey<TFields>): Sort<TFields>[] {
  const current = sorts.find((s) => s.field === field);
  if (!current) {
    return [...sorts, { field, operator: SortOperator.Asc }];
  }
  if (current.operator === SortOperator.Asc) {
    return sorts.map((s) => (s.field === field ? { ...s, operator: SortOperator.Desc } : s));
  }
  return sorts.filter((s) => s.field !== field);
}

export function removeSort<TFields extends object>(sorts: Sort<TFields>[], field: FieldKey<TFields>): Sort<TFields>[] {
  return sorts.filter((s) => s.field !== field);
}

export function moveSort<TFields extends object>(sorts: Sort<TFields>[], field: FieldKey<TFields>, toIndex: number): Sort<TFields>[] {
  const from = sorts.findIndex((s) => s.field === field);
  if (from === -1) {
    return sorts;
  }
  const clamped = Math.max(0, Math.min(toIndex, sorts.length - 1));
  const next = [...sorts];
  const [moved] = next.splice(from, 1);
  next.splice(clamped, 0, moved);
  return next;
}

export function clearSorts<TFields extends object>(): Sort<TFields>[] {
  return [];
}
