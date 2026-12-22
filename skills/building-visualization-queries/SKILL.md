---
name: building-visualization-queries
description: Build filter and sort payloads for the dashworthy/visualizations API in a React app using @dashworthy/ui-react/headless. Use when wiring a React UI (filter builder, sort headers, query panel) to a DataGrid, Chart, or Metric endpoint, or when the user mentions useFilterSetBuilder, useFilterSetManager, useSortManager, filter sets, or sort precedence.
---

# Building Visualization Queries (React)

`@dashworthy/ui-react/headless` gives you three headless hooks that build the exact
`{ filter_sets, sorts }` payload the `dashworthy/visualizations` data endpoints consume. The hooks
hold state and emit a payload — you own fetching and rendering.

## 1. Type your fields once

Describe the filterable/sortable surface as an interface mapping each schema `field` (use the exact
`columns[].field` string from the schema — it carries a `column_` / `floating_filter_` prefix) to
its value type. Pass it as the generic; `field` autocompletes and `value` is checked per field.

```ts
interface UsersGridFields {
  'column_users.id': number;
  'column_users.name': string;
  'column_users.is_active': boolean;
  'column_users.created_at': string;
}
```

Omit the generic for a fully headless builder (`field: string`, `value: unknown`).

## 2. Build one filter set

```tsx
import { useFilterSetBuilder, FilterOperator, FilterSetOperator } from '@dashworthy/ui-react/headless';

const set = useFilterSetBuilder<UsersGridFields>();
const id = set.addFilter({ field: 'column_users.name', operator: FilterOperator.Contains, value: 'acme' });
set.updateFilter(id, { value: 'acme corp' });
set.setOperator(FilterSetOperator.Or);
set.toPayload(); // { filters: [...], filter_set_operator: 'or' }
```

`addFilter` returns the new filter's id — use it for `updateFilter` / `removeFilter` and as the
React `key`. Ids are auto-assigned and stripped from the payload; you never create one.

## 3. Orchestrate many filter sets

```tsx
import { useFilterSetManager, FilterOperator } from '@dashworthy/ui-react/headless';

const filters = useFilterSetManager<UsersGridFields>();
const setId = filters.addFilterSet();
filters.addFilter(setId, { field: 'column_users.is_active', operator: FilterOperator.Equals, value: true });
filters.addFilter(setId, { field: 'column_users.id', operator: FilterOperator.In, value: [1, 2, 3] });
filters.toPayload(); // { filter_sets: [...] }
```

Each filter set becomes its own bracketed `WHERE (...)` group server-side; sets are AND-ed together,
and filters inside a set are combined by that set's `and` / `or` operator.

A filter set must contain at least one filter before you POST it — the backend rejects an empty
`filters` array (and an empty set contributes nothing to the query anyway).

## 4. Build the sort list

```tsx
import { useSortManager, SortOperator } from '@dashworthy/ui-react/headless';

const sorts = useSortManager<UsersGridFields>();
sorts.addSort({ field: 'column_users.created_at', operator: SortOperator.Desc }); // upsert by field
sorts.toggleSort('column_users.name'); // asc -> desc -> removed
sorts.moveSort('column_users.name', 0); // make it the primary sort
sorts.toPayload(); // { sorts: [...] }; array order = precedence; `none` entries are dropped
```

Sorts are keyed by `field` (unique, no id). `toggleSort` is the header-click cycle;
`moveSort` reprioritizes.

## 5. POST the combined query

Merge the two payloads and send them to the visualization's data endpoint:

```ts
await fetch(dataUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ ...filters.toPayload(), ...sorts.toPayload() }),
});
```

## Operator reference

- Filter: `startsWith`, `contains`, `doesNotContain`, `endsWith`, `equals`, `doesNotEquals`,
  `in`, `notIn`, `lt`, `lte`, `gt`, `gte` (via the `FilterOperator` enum).
- Filter-set: `and`, `or` (`FilterSetOperator`).
- Sort: `asc`, `desc`, `none` (`SortOperator`).

Build dropdowns from the exported `FILTER_OPERATORS`, `FILTER_SET_OPERATORS`, `SORT_OPERATORS` arrays.
