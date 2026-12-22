import type { FilterOperator, FilterSetOperator, SortOperator } from './operators';

/** Default field interface — keeps a hook fully headless (field: string, value: unknown). */
export type AnyFields = Record<string, unknown>;

/** The string keys of the consumer's field interface. */
export type FieldKey<TFields extends object> = Extract<keyof TFields, string>;

/** A filter's value for field K: the field's type or an array of it (array covers in / notIn). */
export type FilterValue<TFields extends object, K extends FieldKey<TFields> = FieldKey<TFields>> =
  TFields[K] | TFields[K][];

/** `{ field, operator, value? }` distributed per field so field↔value stay correlated in arrays. */
export type FilterInput<TFields extends object> = {
  [K in FieldKey<TFields>]: {
    field: K;
    operator: FilterOperator;
    value?: FilterValue<TFields, K>;
  };
}[FieldKey<TFields>];

/** A sort entry input (no value). */
export type SortInput<TFields extends object> = {
  field: FieldKey<TFields>;
  operator: SortOperator;
};

// ---- Internal state (filters/sets carry a client-only id; sorts do not) ----
export interface Filter<TFields extends object = AnyFields> {
  id: string;
  field: FieldKey<TFields>;
  operator: FilterOperator;
  value: FilterValue<TFields> | null;
}

export interface FilterSet<TFields extends object = AnyFields> {
  id: string;
  operator: FilterSetOperator;
  filters: Filter<TFields>[];
}

export interface Sort<TFields extends object = AnyFields> {
  field: FieldKey<TFields>;
  operator: SortOperator;
}

// ---- Wire payloads (id-free; snake_case operator keys — match PHP toArray()) ----
export interface FilterPayload<TFields extends object = AnyFields> {
  field: FieldKey<TFields>;
  value: FilterValue<TFields> | null;
  filter_operator: FilterOperator;
}

export interface FilterSetPayload<TFields extends object = AnyFields> {
  filters: FilterPayload<TFields>[];
  filter_set_operator: FilterSetOperator;
}

export interface VisualizationFilterPayload<TFields extends object = AnyFields> {
  filter_sets: FilterSetPayload<TFields>[];
}

export interface SortPayload<TFields extends object = AnyFields> {
  field: FieldKey<TFields>;
  sort_operator: SortOperator;
}

export interface VisualizationSortPayload<TFields extends object = AnyFields> {
  sorts: SortPayload<TFields>[];
}
