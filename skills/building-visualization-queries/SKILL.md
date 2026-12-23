---
name: building-visualization-queries
description: Build filter and sort requests for dashworthy/visualizations data endpoints in React with @dashworthy/ui-react/headless, and send them through the host's UiAdapter. Use when building a custom UI (filter builder, sort headers, query panel) over a DataGrid, Chart or Metric endpoint, when choosing field names such as column_Name for filters and sorts, or when the user mentions useFilterSetBuilder, useFilterSetManager, useSortManager, useVisualizationData, filter sets or sort precedence.
---

# Building visualization queries (React)

## Do you need the hooks?

- **A grid:** use `ManagedDataGrid` from `@dashworthy/ui-react/grid`. It builds and sends the
  filters, sorts and page itself. To narrow every request, pass `baseFilterSets`. That is a view
  filter, not access control: scope what a person may see in the grid's `getQuery()`.
- **A metric or chart on a dashboard:** use the widgets from `@dashworthy/ui-react/widgets`.
- **A UI of your own over a visualization endpoint:** use the hooks in
  `@dashworthy/ui-react/headless`. They hold the state and build the `{ filter_sets, sorts }` body.
  They render nothing and send nothing. Send the body with `useVisualizationData` (step 6).

## 1. Name each field by its alias

A field is a prefix plus the alias, the second argument to `make()`. It is never the query
expression, the first argument:

```php
Number::make('users.id', 'ID')->asRowKey(),   // field: column_ID
Text::make('users.name', 'Name'),             // field: column_Name
Boolean::make('users.is_active', 'Active'),   // field: column_Active
DateTime::make('users.created_at', 'Joined'), // field: column_Joined
```

The server matches a filter or a sort on the exact field, and skips a field it does not know
without an error. A filter on `column_users.name` sends without a problem and returns every row.

Take the fields from the visualization's schema (POST `…/schema`) instead of writing them by hand:

| What | Schema key | Prefix |
| --- | --- | --- |
| A grid column | `columns[].field` | `column_` |
| A chart's label | `label.field` | `label_` |
| A chart's dataset | `datasets[].field` | `dataset_` |
| A metric's value | `value.field` | `value_` |
| A floating filter, on any visualization | `floating_filters[].field` | `floating_filter_` |

- A grid column's `is_sortable` and `is_filterable` say what to offer. Only the front end reads
  them, so a sort or filter on such a column is still applied: offer only what they allow.
- A column filled by a hydrator has no SQL, so the server skips a sort or filter on it.

## 2. Type your fields once

Map each field to its value type, and pass the interface as the hooks' type argument. `field` then
autocompletes, and `value` is checked against that field's type:

```ts
interface UsersGridFields {
  column_ID: number;
  column_Name: string;
  column_Active: boolean;
  column_Joined: string;
}
```

Without the type argument, `field` is any string and `value` is `unknown`.

## 3. Build one filter set

```tsx
import { useFilterSetBuilder, FilterOperator, FilterSetOperator } from '@dashworthy/ui-react/headless';

const set = useFilterSetBuilder<UsersGridFields>();
const id = set.addFilter({ field: 'column_Name', operator: FilterOperator.Contains, value: 'acme' });
set.updateFilter(id, { value: 'acme corp' });
set.setOperator(FilterSetOperator.Or);
set.toPayload(); // { filters: [{ field, value, filter_operator }], filter_set_operator: 'or' }
```

`addFilter` returns the new filter's id. Use it for `updateFilter` and `removeFilter`, and as the
React `key`. The hooks make the ids (pass `generateId` to make them yourself), and leave them out
of the payload.

## 4. Hold several filter sets

```tsx
import { useFilterSetManager, FilterOperator } from '@dashworthy/ui-react/headless';

const filters = useFilterSetManager<UsersGridFields>();
const setId = filters.addFilterSet();
filters.addFilter(setId, { field: 'column_Active', operator: FilterOperator.Equals, value: true });
filters.addFilter(setId, { field: 'column_ID', operator: FilterOperator.In, value: [1, 2, 3] });
filters.toPayload(); // { filter_sets: [...] }
```

- Each filter set is its own bracketed `where (…)` group, and the sets are combined with `and`.
  Inside a set, the set's operator (`and` or `or`) combines the filters.
- A set must hold at least one filter. The server refuses an empty `filters` array with a 422.
- `in` and `notIn` take a list of values, each a string, number, boolean or null. Every other
  operator takes one such value, and the server refuses a list for it with a 422. The types allow
  a list for any operator, so check this yourself.

## 5. Build the sort list

```tsx
import { useSortManager, SortOperator } from '@dashworthy/ui-react/headless';

const sorts = useSortManager<UsersGridFields>();
sorts.addSort({ field: 'column_Joined', operator: SortOperator.Desc }); // adds, or replaces this field's sort
sorts.toggleSort('column_Name'); // no sort -> asc -> desc -> no sort
sorts.moveSort('column_Name', 0); // makes it the first sort
sorts.toPayload(); // { sorts: [{ field, sort_operator }] }, first = applied first; `none` sorts are left out
```

Sorts are keyed by `field`, so there is one per field and no id. `toggleSort` is the cycle for a
header click. `moveSort` changes the order, and an index past either end moves it to that end.

## 6. Send the request through the adapter

`Route::dataGrid()`, `Route::chart()` and `Route::metric()` register a POST `…/data` and a POST
`…/schema` route for each visualization, such as `grids.users.data`. With Wayfinder, take the url
from the route function:

```tsx
import { useVisualizationData } from '@dashworthy/ui-react';
import type { GridDataResponse } from '@dashworthy/ui-react/grid';
import { data } from '@/routes/grids/users';

const body = { page: 1, per_page: 25, ...filters.toPayload(), ...sorts.toPayload() };
const { status, response, refetch } = useVisualizationData<GridDataResponse>(data.url(), body);
const rows = response?.data ?? []; // response is null until the first success; row.column_Name
```

- `useVisualizationData` posts through the host's `UiAdapter`, so the request goes out the way
  the app sends its others: an Inertia app's adapter sends the XSRF token and asks for JSON. A
  failed request is a `status`, never an exception. It posts again when the body's contents or the url change, and keeps the last
  successful response on screen while the next one loads and after one fails.
- `status` is `loading`, `ready`, `failed` or `locked`. `locked` is a 423: the endpoint needs the
  person to confirm their password first. Every other failure, a 422 included, is `failed`, and
  the hook drops the server's validation messages: it cannot tell you which filter was wrong.
- Only `request(route, body)` on the adapter from `useUiAdapter()` gives you the messages. It
  answers `ok`, `invalid` (a 422, with the messages), `locked` or `failed`, and never throws. Use
  it for a request whose 422 you must show, and for a single request outside the hook's cycle,
  such as an export.
- Do not call `fetch` yourself. A web route refuses a POST without the XSRF token (419), and
  without `Accept: application/json` a validation failure is a redirect, not a 422.

What each endpoint reads:

| Endpoint | Reads |
| --- | --- |
| A grid's data | `filter_sets`, `sorts`, and `page` with `per_page` (at most 1000), or `first` with `last` |
| A chart's data | `filter_sets`, `sorts` |
| A metric's data | `filter_sets` only. A metric ignores `sorts` |

## Operator reference

The values are the same as dashworthy/visualizations' PHP enums.

- Filter (`FilterOperator`): `startsWith`, `contains`, `doesNotContain`, `endsWith`, `equals`,
  `doesNotEquals`, `in`, `notIn`, `lt`, `lte`, `gt`, `gte`.
- Filter set (`FilterSetOperator`): `and`, `or`.
- Sort (`SortOperator`): `asc`, `desc`, `none`.

Build dropdowns from the exported `FILTER_OPERATORS`, `FILTER_SET_OPERATORS` and
`SORT_OPERATORS` arrays.
