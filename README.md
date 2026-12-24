# @dashworthy/ui-react

Shared React components for dashworthy apps: the UI primitives, the managed data grid, the
dashboard widgets, a code viewer and a diff view, a markdown editor, the run views, the Tailwind
theme they are styled with, and the headless hooks that build filter and sort payloads for the
visualizations API.

| Entry | What it holds |
| --- | --- |
| `@dashworthy/ui-react` | UI primitives (Button, Dialog, Sidebar, Textarea, …), `Toolbar`, `ConfirmToView`, `ReasonDialog`, `EmptyState`, `HintedInput`, `RecordHeader`, the adapter, `useVisualizationData` |
| `@dashworthy/ui-react/grid` | `ManagedDataGrid` and its quick search, chips, row menu, empty slot, saved views, filters and pager; `GridTable`, its table alone |
| `@dashworthy/ui-react/widgets` | `WidgetRenderer` and the metric, chart and data grid widgets |
| `@dashworthy/ui-react/headless` | Headless hooks, operators, payload types and helpers for filter and sort payloads (no UI) |
| `@dashworthy/ui-react/versions` | `VersionHistory`: numbered versions with who, when and why, a published pointer, publish and roll back; `VersionTimeline`, versions on a rail picked to compare; `VersionCompare`, two versions' changes with From and To |
| `@dashworthy/ui-react/docs` | Components for a documentation site: code blocks, field tables, diagrams, navigation and search |
| `@dashworthy/ui-react/problems` | `ProblemsList`, and helpers that turn an error bag into problems, problems into line markers, and hidden characters into marks |
| `@dashworthy/ui-react/docs.css` | The article styles of a documentation site, on Tailwind Typography |
| `@dashworthy/ui-react/code` | `CodeView`, read-only code with line numbers, YAML colours, copy, wrap, highlighted lines and markers; the YAML tokenizer |
| `@dashworthy/ui-react/diff` | `DiffView`, two versions of a text, unified or side by side; the line and word diff |
| `@dashworthy/ui-react/markdown` | `MarkdownEditor`, a markdown source editor with a toolbar and a preview, and `MarkdownPreview`, saved markdown drawn read-only, mermaid diagrams included |
| `@dashworthy/ui-react/theme.css` | Tailwind v4 theme tokens, light and dark |
| `@dashworthy/ui-react/branch-graph` | `BranchGraph`, a run as lanes over time that fork at each parallel stage and join back, and the types it takes |
| `@dashworthy/ui-react/run-tree` | `RunTree`, a run as a tree of cards, and the run views' shared types |
| `@dashworthy/ui-react/time-split` | `TimeSplit`, where a run's time went, and the types it takes |
| `@dashworthy/ui-react/lanes` | `RunLanes`, a live timeline with a lane for each worker, and the types it takes |
| `@dashworthy/ui-react/handoff` | `HandoffRelay`, a run's steps in order with what each handed on to the next, and the types it takes |
| `@dashworthy/ui-react/sequence` | `SequenceDiagram`, a run's calls and replies between its steps, gates and commands, and the types it takes |
| `@dashworthy/ui-react/timeline` | `Timeline`, a run as a Gantt of its stages' visits, gates and commands |
| `@dashworthy/ui-react/run-timeline` | `RunTimeline`, a run told step by step in the order its steps started, and the types it takes |
| `@dashworthy/ui-react/inbox` | `RunInbox`, a calm board or list of runs in flight, waiting on a person and ended, and the types it takes |
| `@dashworthy/ui-react/crew` | `RunCrew`, a crew as a tree of cards with what each member is doing, its context, tools and last handoff, and the types it takes |
| `@dashworthy/ui-react/fleet` | `RunFleet`, several runs side by side, each card summing up its tree and opening it, and the types it takes |

## Install

The package is on [GitHub Packages](https://github.com/dashworthy/ui-react/pkgs/npm/ui-react),
private to the dashworthy organization. It is not on the public npm registry.

1. Tell npm where `@dashworthy` packages come from. Add an `.npmrc` beside the app's
   `package.json` and commit it. It holds the variable's name, never a token:

   ```ini
   @dashworthy:registry=https://npm.pkg.github.com
   //npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
   ```

2. Make a token that can only read packages: a classic personal access token with the
   `read:packages` scope and no other. GitHub Packages accepts only classic tokens, not
   fine-grained ones. Keep it in your password manager or keychain, for example on macOS:

   ```bash
   security add-generic-password -a "$USER" -s npm-dashworthy-read -w   # asks for the token
   ```

   Do not use the GitHub CLI's token (`gh auth token`): it can also push code and change
   workflows (`repo`, `workflow` and more).

3. Install, with the token set for that one command only:

   ```bash
   NODE_AUTH_TOKEN="$(security find-generic-password -s npm-dashworthy-read -w)" npm install @dashworthy/ui-react
   NODE_AUTH_TOKEN="$(security find-generic-password -s npm-dashworthy-read -w)" npm ci
   ```

   Never `export NODE_AUTH_TOKEN` in a shell you keep open, as the install scripts of every
   dependency installed from that shell can read an exported variable. The scripts of the one
   command can still read it, which is why the token can only read packages. Without a token,
   the install of `@dashworthy/ui-react` fails with a 401 or 404 from `npm.pkg.github.com`.

Commit your app's lock file. It pins the exact version npm installed, so install from it with
`npm ci` everywhere else, CI included.

### GitHub Actions

The workflow's own `GITHUB_TOKEN` installs the package. First, on the package's page, open
**Package settings**, and under **Manage Actions access** add the app's repository with the
**Read** role. Then give the token to the install step only:

```yaml
permissions:
  contents: read
  packages: read

steps:
  - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
    with:
      persist-credentials: false
  - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
    with:
      node-version: 22
      registry-url: https://npm.pkg.github.com
      scope: '@dashworthy'
  - run: npm ci
    env:
      NODE_AUTH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

### Docker builds and deploy servers

A Docker build gets the read token as a build secret, which BuildKit mounts for one `RUN` and
never writes into a layer. Never pass the token with `ARG` or `ENV`, or `COPY` a file that holds
it: those stay in the image and its history.

```dockerfile
# syntax=docker/dockerfile:1
COPY package.json package-lock.json .npmrc ./
RUN --mount=type=secret,id=npm_token,env=NODE_AUTH_TOKEN npm ci
```

```bash
NODE_AUTH_TOKEN="$(security find-generic-password -s npm-dashworthy-read -w)" \
  docker build --secret id=npm_token,env=NODE_AUTH_TOKEN .
```

A deploy server that runs `npm ci` gets the read token the same way: from the deploy tool's
secret store, for the `npm ci` command only. Never write it into the server's `.npmrc`, a shell
profile or a file in the release. Give each server its own token, so you can revoke one alone.

### Dependabot

Dependabot needs a read token to see new versions. Store a classic token with only
`read:packages` as a Dependabot secret (**Settings › Secrets and variables › Dependabot**), and
name the registry in `.github/dependabot.yml`:

```yaml
version: 2
registries:
  dashworthy:
    type: npm-registry
    url: https://npm.pkg.github.com
    token: ${{ secrets.DASHWORTHY_PACKAGES_READ_TOKEN }}
updates:
  - package-ecosystem: npm
    directory: /
    registries:
      - dashworthy
    schedule:
      interval: weekly
```

### From git

An app can also install the package from git, pinned to a commit by its full id:

```json
"@dashworthy/ui-react": "github:dashworthy/ui-react#<full commit id>"
```

npm clones the repository with git, so git needs read access to it: an HTTPS credential, such as
the GitHub CLI's helper on your machine or a read-only token in a container, or an SSH key. npm 12
installs a git dependency only when the app's `.npmrc` allows it with `allow-git=root`.

npm packs a git dependency by `files`: `dist/`, `src/` and `.storybook/fake-adapter.ts`. The
package has no `prepare` script, so no npm builds `dist/` or runs any of the package's code at the
install, and the app reads the source:

- each entry, `@dashworthy/ui-react/<entry>`, is `src/<entry>.ts`, and the package itself is
  `src/index.ts`: aliases in the app's Vite config, and `paths` in its `tsconfig.json`;
- the theme is `src/theme.css`, imported by its path in `node_modules`;
- a Storybook's fake adapter is `.storybook/fake-adapter.ts`.

npm 10 and earlier run a git dependency's `prepare` whatever `ignore-scripts` says, and npm 11 and
later run none under `ignore-scripts=true`. As the package has a `build` script, npm 10 and 11
also install its dev packages in a temporary clone first, though no script runs there under
`ignore-scripts`, and then build nothing. npm 12 and later skip that install, so an app that wants
none of the package's install steps to run installs with npm 12 or later.

A release leaves `src/`, but for `theme.css` and `docs.css`, and the fake adapter out.

### Peer dependencies

React 19.2 or later, React DOM 19.2 or later and Tailwind CSS 4 are peer dependencies, for every
entry: the package uses `useEffectEvent`, which is stable from React 19.2. At runtime the headless
entry imports only React.

`@tailwindcss/typography`, a 0.5 release from 0.5.20 (`^0.5.20`), is an optional peer dependency:
only `docs.css` needs it.
If you import `docs.css`, install it in your app (`npm install -D @tailwindcss/typography`). npm
does not install it for you, so an app that does not use the docs styles does not get it.

### Licences of the markdown entry's dependencies

The `./markdown` entry's own dependencies are MIT (CodeMirror, Lezer, react-markdown, remark-gfm
and mermaid), except DOMPurify, which is `MPL-2.0 OR Apache-2.0`: take it under Apache-2.0.
Diagrams are drawn with mermaid's single-file build, `mermaid/dist/mermaid.min.js`, which bundles
mermaid and every package it needs to run. Their licences are MIT, ISC (most d3 modules,
internmap, delaunator), BSD-3-Clause (d3-ease, d3-sankey and its older d3-array, d3-path, d3-shape,
and rw), Apache-2.0 (chevrotain), Unlicense (robust-predicates), `MPL-2.0 OR Apache-2.0`
(DOMPurify's own copy) and `EPL-2.0 OR GPL-3.0-or-later` (**elkjs**, the ELK layout a diagram asks
for with `layout: elk`). A release's `dist/` holds that build as text, in a chunk that loads with
the first diagram, and an app that imports `./markdown` ships it. An app's licence tools read
`node_modules`, so they see ui-react's own licence there, not those packages'. So a release ships
**`dist/THIRD_PARTY_NOTICES.md`**, which the build writes: each of those packages, with its version
and licence, and the licence text it ships. Ship it, or what it says, with your app. An app that
installs ui-react from git bundles the same file from its own `node_modules/mermaid`, where its
licence tools see mermaid and its packages; the notices file is in a release's `dist/` only.
EPL-2.0 is a weak copyleft licence: an app that ships elkjs to browsers keeps its licence notice and
says where its source is (<https://github.com/kieler/elkjs>), as it does for any EPL-2.0 code. The
build itself keeps no elkjs notice; the notices file holds it.

## Theme

Import the theme after Tailwind in your app's stylesheet:

```css
@import 'tailwindcss';
@import '@dashworthy/ui-react/theme.css';
```

Dark mode follows a `dark` class on an ancestor (usually `<html>`).

Form controls (`Input`, `Textarea`, `SelectTrigger`, `Checkbox`, the `InputOTP` slots,
`SidebarInput`, and the date range field of a filter set or the floating filters) draw their
border in `--control`: `#737373` in light and `#a1a1a1` in dark, each 3:1 or more against the page
and the control's fill, as WCAG 1.4.11 asks of a control's only boundary. A disabled control, and a
read-only field, is filled with `--muted` instead of faded, so its border keeps that contrast. A
focused field draws its border in `--primary`, and the `InputOTP` slot that takes the next key is
framed in `--primary`. A focused field that is invalid keeps its red border and draws a solid red
ring. `theme.css` sets `--control` with its other colours, so a host that changes the palette sets
`--control` too, and checks it for 3:1 against its own `--background` and `--muted`. `--input`
still fills a `SelectTrigger` in dark mode, and draws the outline buttons, toggles and the
calendar's month and year pickers.

`Badge` and `Button` draw their shadow and their focus ring as box-shadows of their own, so they
show in a shadow root too, where Tailwind's `shadow-*` and `ring-*` utilities draw nothing. A
`shadow-*`, `inset-shadow-*`, ring width (`ring-2`, `focus-visible:ring-4`) or `inset-ring-*` in
`className` still replaces them under the same variants, as `cn` takes either for the other. A ring
colour alone (`focus-visible:ring-primary`) sets no box-shadow, so it no longer recolours the focus
ring: set `--button-ring` or `--badge-ring` instead, as in
`className="focus-visible:[--button-ring:var(--color-primary)]"`.

## Adapter

The grid and widgets never talk to a server or router directly. Wrap them in a
`UiAdapterProvider` that supplies the host's:

```tsx
import { UiAdapterProvider } from '@dashworthy/ui-react';
import type { UiAdapter } from '@dashworthy/ui-react';

const adapter: UiAdapter = {
  // Send JSON; answer ok / invalid (422) / locked (423) / failed. Never throw.
  request: async (route, body, { confirmsLocally, signal } = {}) => {
    /* … */
  },
  timezone: 'Europe/London',
  confirm: { available: true, open: () => location.assign('/confirm-password') },
  notifyFailure: (message, detail) => toast.error(message, { description: detail }),
};

<UiAdapterProvider adapter={adapter}>{children}</UiAdapterProvider>;
```

A `route` is `{ url, method }`, the shape Wayfinder route functions return. For an Inertia
implementation, see
[`resources/js/lib/inertia-ui-adapter.tsx`](https://github.com/dashworthy/skeleton/blob/master/resources/js/lib/inertia-ui-adapter.tsx)
in dashworthy/skeleton.

Primitives that use tooltips also need a `TooltipProvider` above them.

## Grid

`ManagedDataGrid` (from `@dashworthy/ui-react/grid`) draws a dashworthy/visualizations data grid
from its schema (`schema`, or `schemaUrl` to fetch it) and its `dataUrl`.

### Reloading the rows

After a write (a record added, edited or deleted), reload the grid's rows through its `ref`
instead of remounting it. The person keeps their filters, sorts, page and selection:

```tsx
import { ManagedDataGrid } from '@dashworthy/ui-react/grid';
import type { ManagedDataGridHandle } from '@dashworthy/ui-react/grid';

const grid = useRef<ManagedDataGridHandle>(null);

<ManagedDataGrid ref={grid} schema={schema} dataUrl={dataUrl} />;

await save(person);
await grid.current?.refetch(); // settles once the new rows are on screen
```

`refetch()` posts the grid's current request again: the same page, page size, sorts and filters.
The old rows stay on screen until the new ones land. The handle is one object for the grid's
life, so a copy kept from an earlier render still reloads the page the grid shows now.

- If the page is now past the last page (its last rows were deleted), the grid moves to the last
  page.
- A grid given only a `schemaUrl` has the handle from its first render. Before its schema
  arrives, and while a page grid waits for its saved views, `refetch()` settles without a request.

`refetch()` keeps the selection, so a host that deletes selected rows drops them from it. It
drops only the rows it removed, so when a delete fails partway, the rows already deleted are not
left selected:

```tsx
const removed: GridRow[] = [];

try {
    for (const row of selected) {
        await remove(row);
        removed.push(row);
    }
} finally {
    grid.current?.deselect(removed); // the rows not removed stay selected
    await grid.current?.refetch();
}
```

`deselect(rows)` drops the rows from the selection, matched by the schema's row key, including
rows selected on another page, so they are no longer counted or acted on as selected. Rows that
are not selected are ignored, and so are rows without the schema's row key. Before a `schemaUrl`
grid's schema arrives, it does nothing.

### Quick search, chips and the row menu

Three optional props add a page grid's quick controls. A grid that leaves them out is unchanged.
The labels, fields and options come from your page: the grid's own words are only "Clear
search", the menu column's hidden header "Actions", and "Actions for" before each row's label.

```tsx
import { ManagedDataGrid } from '@dashworthy/ui-react/grid';
import { FilterOperator } from '@dashworthy/ui-react/headless';

<ManagedDataGrid<PersonRow>
    schema={schema}
    dataUrl={dataUrl}
    views={views}
    search={{ label: 'Search people', placeholder: 'Search name or email', fields: ['column_Name', 'column_Email'] }}
    quickFilter={{
        label: 'Role',
        field: 'column_Role',
        options: [
            { label: 'All', filter: null },
            { label: 'Admin', filter: { operator: FilterOperator.In, value: ['admin'] } },
            { label: 'No role', filter: { operator: FilterOperator.In, value: [null] } },
        ],
    }}
    rowActions={(person) => [
        { label: 'Send link', icon: <Mail />, run: sendLink },
        { label: 'Revoke tokens', icon: <KeyRound />, destructive: true, run: revokeTokens },
    ]}
    rowLabel={(person) => person.column_Name}
/>;
```

- **`search`** draws a box first on the toolbar, named by `label`, with `placeholder` as its hint
  (`label` when left out). Once typing pauses (`GRID_SEARCH_DEBOUNCE_MS`, 300 ms), the text is
  sent as one OR filter set, `contains` the text on each of `fields`, and the grid goes back to
  page 1. The text is trimmed and cut to `GRID_SEARCH_MAX_LENGTH` (200) characters. The clear
  button and Escape clear it at once. Name text columns in `fields`: the server compares as it
  does for a column's `contains` filter.
- **`quickFilter`** draws chips after the search: a toolbar of toggle buttons named by `label`,
  one pressed at a time (`aria-pressed`). A chip sets `field`'s own filter, the set its column
  popover edits, to its one `filter`; the option whose `filter` is `null`, such as All, clears it.
  Pressing the pressed chip goes back to that option. The chip pressed follows the field's filter:
  when the popover sets a filter no chip names, no chip is pressed. The chips are one Tab stop,
  and the arrow keys, Home and End move between them.
- **`initialState.quickFilter`** names, by its label, the chip pressed when the grid opens, such
  as `initialState={{ pageSize: 25, quickFilter: 'Active' }}`. It is the page's own setup: the
  first request carries its filter, the person can still press All or another chip, the view
  picker's Default goes back to it, and the grid opens with no unsaved changes. A saved view that
  sets its own filters wins over it, `[]` included, which shows every row. A view whose filters
  are null keeps it. A label no option bears, or an embedded grid, presses no chip.
- A chip's filter that a text box cannot hold, such as `in [null]` or `notIn [null]`, goes through
  the column's popover and Advanced unchanged: each lists the chip's operator even when the
  column's type does not offer it, shows the value in words (`(none)` for null), and keeps it as
  it is until that condition is edited. A text or number box shows the words as its placeholder, a
  Yes/No select as its own, and a date input, which draws no placeholder, beside it.
- **`rowActions`** adds a last column, pinned right, with a ⋯ button on each row, named
  "Actions for" and `rowLabel(row)` (the row's key without `rowLabel`, or when it gives no text
  or blank text). Its menu lists the items
  `rowActions(row)` gives when it opens, and each item's `run` gets the row. A `destructive` item
  takes the destructive colour, set off by a separator. A click or a key in the menu never opens
  the row (`onRowClick`) or selects it.
- A **`disabled`** item stays in its place, in muted words, and the arrow keys still reach it, as
  a menu's disabled items do (`aria-disabled`). No click, Enter or Space runs it, and the menu
  stays open. Its `disabledReason`, when given, shows in a tooltip beside it while the pointer
  or the focus is on it, opened in the menu's root, and is the item's accessible description. A
  click leaves the reason showing, and Escape closes the menu as on any item. The item's focus
  outline is drawn at full strength, so it still meets 3:1.

The search and the chip are filters in the grid's one list, so a saved view keeps them with the
other filters, applying the view shows the text and presses the chip again, and changing either
marks the view changed. A view keeps a chip's operator even when the column's own type does not
offer it in its popover, such as `notIn` on a `chip` column.

An embedded grid has no toolbar, so it shows no search or chips.

The box, the chips and the menu work inside a shadow root: the menu opens in the root its button
is in, and they move the keyboard focus there themselves. Their borders, outlines and shadows set
each property alone, not through a Tailwind utility that reads a variable only `@property` sets.

### The empty slot

`empty` takes the body's place when the grid holds no rows and nothing narrows them, such as
your page's words and its add button. The grid adds no words of its own to it.

```tsx
<ManagedDataGrid
    schema={schema}
    dataUrl={dataUrl}
    search={search}
    empty={
        <div className="flex flex-col items-center gap-3 py-8 text-center">
            <p className="font-medium">No workers yet</p>
            <Button size="sm" onClick={openAddWorker}>Add worker</Button>
        </div>
    }
/>;
```

`EmptyState`, from the main entry, draws such words with an icon: see [Empty states, hinted
inputs and record headers](#empty-states-hinted-inputs-and-record-headers).

- The slot shows only when the data answers a `total` of 0 and the grid's own filter list is
  empty: no search text, no pressed chip, and no column, floating or Advanced filter, whether the
  person or a saved view set it. While any of those narrows the rows, the body says "No
  results." as before, so the slot never says a filtered list is empty. Clearing them brings the
  slot back once the new rows arrive.
- `baseFilterSets` do not count. They are the page's own scope, which the person cannot see or
  clear, so the slot's words are the page's to choose for that scope.
- Nor does the chip pressed at start (`initialState.quickFilter`), which is the page's own setup:
  under it the slot shows, and under any other chip "No results." does. A page that opens on a
  chip words its slot for that chip, such as "No active workers", since the other chips may
  still hold rows.
- Loading, a failed request and a locked one keep their own states: skeleton rows, the failure
  with Retry, and the confirm prompt. The slot never shows before the rows have answered.
- The slot fills one cell across every column, under the header. The pointer does not tint it,
  and its words may wrap. The toolbar stays, so the search and the page's add button stay where
  they are.
- `null`, `false` or no `empty` keeps "No results.", so a grid that passes no slot is unchanged.
  An embedded grid shows the slot by the same rules.
- `GridTableBody` takes the same `empty` prop and shows it whenever it has no rows. The grid
  decides when to pass it.

### Cells

| Column type | Cell |
| --- | --- |
| `boolean` | Yes or No |
| `chip` | A badge in the value's severity: `meta.severity[value]`, else `meta.default_severity`, else `secondary` |
| `date`, `datetime`, `time` | Formatted, in the adapter's `timezone` for moments |
| `number`, with `meta.number_format` | Formatted with those `Intl.NumberFormat` options, such as $1,234.50 |
| any, when null | An em dash |
| any, when empty, with `meta.empty_text` | That text, muted, such as "No price" |

A column's `meta.empty_text` is what its empty cells show: null, undefined or an empty string. The
text is drawn muted, in `text-foreground/70`, which meets 4.5:1 on every row, striped, hovered or
selected (`text-muted-foreground` does not on the last two), and as text, never as markup. A value
such as 0 or false is not empty. Without `empty_text`, or with one that is blank or not text, a
null cell shows the em dash, as before.

A `number` column's `meta.number_format` holds the options `Intl.NumberFormat` takes, and its
cells are formatted with them in `en-US`. For US dollars with two places at least and up to six:

```php
Number::make('price.input', 'Input per 1M tokens')->meta('number_format', [
    'style' => 'currency',
    'currency' => 'USD',
    'minimumFractionDigits' => 2,
    'maximumFractionDigits' => 6,
]);
```

The grid then draws 0.075 as $0.075, 0 as $0.00 and 1234.5 as $1,234.50, while the server still
sends, sorts and filters numbers. A finite number is formatted, and so is text that reads as a
number, as a database sends a decimal column (`"0.075000"`). Any other value, a format that is
not an object of options, and options `Intl` refuses (a `currency` style with no `currency`, or
200 fraction digits) show the value as plain text, as a number column with no format does. An
empty cell keeps its `empty_text` or em dash. visualizations' `->displayFormat()` (`meta.format`)
is not read for numbers.

Chip severities use theme colours: `success`, `info` and `warning` (new tokens, each with a
`-foreground` for its text), `danger` the destructive colour, `primary`, `secondary`, and
`contrast` the foreground colour. Restyle them by overriding `--success`, `--info`, `--warning`
and their `-foreground` tokens in your CSS.

Date values are read as the database sends them:

- A moment (`2026-07-01 13:30:00`, or ISO with `T`, `Z` or an offset) is UTC unless it names an
  offset, and is shown in the adapter's `timezone`.
- A calendar date (`2026-03-01`) and a clock time (`14:30:00`) are shown as written, with no
  zone shift. In a `date` column, a moment at exactly midnight UTC
  (`2026-03-01T00:00:00.000000Z`, as Laravel's `date` cast sends a day) is that calendar day.
- Anything else, including an impossible date or offset, is shown as written. A value that is
  not text at all (an object) is shown as its JSON if `String` cannot convert it.

The defaults are `Mar 1, 2026` (date), `Mar 1, 2026, 2:30 PM` (datetime) and `2:30 PM` (time,
with seconds when they are not zero).

A column's `meta.format` (visualizations' `->displayFormat()`, a PHP `date()` format) is honoured
for these characters:

| Part | Characters |
| --- | --- |
| Day | `d D j l N S w` |
| Month | `F M m n` |
| Year | `Y y` |
| Time | `a A g G h H i s` |

`\` prints the next character as written. Any other character, including PHP characters not in
this list (such as `T`, `e`, `U`), is printed as written.

### The table alone

`GridTable` is the grid's table without its toolbar, pager, views or Advanced sheet, for a page
that draws its own controls around it: the header, with each column's sort button and filter
popover, and the body, with its loading, failure, locked and empty states. `ManagedDataGrid`
draws its table with it. Every piece of state is the page's own: the table shows what it is given
and asks for each change through a callback.

```tsx
import { GridTable } from '@dashworthy/ui-react/grid';
import type { GridTableProps } from '@dashworthy/ui-react/grid';

const [sorting, setSorting] = useState<GridTableProps['sorting']>([]);
const [filterSets, setFilterSets] = useState<GridTableProps['filterSets']>([]);
const [columnVisibility, setColumnVisibility] = useState<GridTableProps['columnVisibility']>({});

<div className="min-h-0 flex-1 overflow-auto rounded-md border [&_[data-slot=table-container]]:overflow-visible">
    <GridTable<PersonRow>
        schema={schema}
        rows={rows}
        sorting={sorting}
        onSortingChange={setSorting}
        filterSets={filterSets}
        onFilterSetsChange={setFilterSets}
        searchFields={['column_Name', 'column_Email']}
        columnVisibility={columnVisibility}
        status={status}
        onRetry={refetch}
        onRowClick={openPerson}
        rowActions={(person) => [{ label: 'Send link', icon: <Mail />, run: sendLink }]}
        rowLabel={(person) => person.column_Name}
    />
</div>;
```

- **`sorting`** is what the header arrows show. A sort button asks `onSortingChange` for the next
  sorting, as TanStack's updater; nothing moves until the page hands the new sorting back. The
  page sends it with its data request, as the table sorts nothing itself.
- **`filterSets`** is the grid's one list of filter sets, the request's `filter_sets`. Each
  header's popover shows the one set that column owns and replaces only that set where it stands,
  through `onFilterSetsChange`, which takes an update of the list as a state setter does. A column
  also used in a set no popover owns, such as one an Advanced builder made, is marked and says
  "Also filtered in Advanced." in its popover.
- **`searchFields`** are the fields of the page's quick search. Its own set (`searchSetIndex`) is
  never taken by a popover, even when it is on one column alone, and does not mark a column as
  filtered elsewhere.
- **`columnVisibility`** hides the columns it turns off, by field. A columns menu beside the table
  takes the schema in place of a table: `<GridColumnsMenu schema={schema}
  columnVisibility={columnVisibility} onColumnVisibilityChange={setColumnVisibility} />` lists every
  column but the row key.
- **`status`**, **`onRetry`** and **`empty`** are `GridTableBody`'s: skeleton rows while
  `loading`, the failure with Retry when `failed`, the confirm prompt when `locked`, and when
  `ready` with no rows, `empty` or "No results.". The table shows `empty` whenever it has no rows;
  the page decides when to pass it.
- **`rowActions`** and **`rowLabel`** add the ⋯ column, pinned right after the schema's own right
  pins, as on `ManagedDataGrid`. `rowActionsLabel` is its header for screen readers, "Actions"
  when left out.
- **`rowSelection`** and **`onRowSelectionChange`** make rows selectable: a checkbox column first,
  pinned left, whose header ticks the page. Without `onRowSelectionChange` rows cannot be selected.
- The header is sticky and muted. Put the table in a box that scrolls, with
  `[&_[data-slot=table-container]]:overflow-visible`, so the header sticks to that box. Date and
  time cells are shown in the adapter's `timezone`.

The TanStack table stays inside `GridTable`: its object stays the same while its state changes,
so code the React Compiler memoizes would keep what its methods last answered, and a page under the
compiler could not hold one itself. The compiler leaves `GridTable` unmemoized, as it calls
`useReactTable`, and `GridTableBody` opts out with `'use no memo'`, so the arrows and the rows
follow the props.

## Asking why

`ReasonDialog` (from the main entry) asks for a reason before it confirms an action: a save, a
publish, a roll back or an archive. The reason is required and trimmed before it is checked or
sent. Confirm sends it, and so does Ctrl+Enter (Cmd+Enter on a Mac); Enter alone starts a new line.

```tsx
import { Button, ReasonDialog } from '@dashworthy/ui-react';

<ReasonDialog
  trigger={<Button variant="outline">Archive</Button>}
  title="Archive the review flow"
  description="Its runs and versions are kept."
  confirmLabel="Archive"
  variant="destructive"
  maxLength={255}
  error={errors.reason}
  onConfirm={(reason, { signal }) => archive({ reason }, { signal })} // a Promise
/>;
```

- `onConfirm(reason, { signal })` returns a Promise (or any thenable). While it is pending, the
  dialog says it is working, the reason is read-only (and filled grey), and it sends nothing more;
  a held Ctrl+Enter sends once. When the promise resolves, the dialog closes and focus goes back to
  what opened it. Each opening sends once: a press after its send resolved sends nothing, however
  late the host closes the dialog. When the promise rejects, the dialog stays open with the reason
  as typed and says why. A press made before the refusal shows, or within half a second of it,
  sends nothing: a click of any kind, such as the second click of a double-click on Confirm, or a
  key, such as a second quick Ctrl+Enter. An edit of the reason, or a moment's wait, lets it send
  again. After the wait, the first click the system counts as a second or later click is ignored
  once, unless an edit of the reason or a single click after the wait came first.
- Cancel, Escape and the close button (and, with nothing pending, a press outside) ask the host to
  close the dialog, and from then on the opening sends nothing, however late the host closes it:
  Confirm is disabled. A controlled host that ignores `onOpenChange(false)` keeps the dialog open;
  editing the reason then lets it send again.
- Cancel, Escape and the close button abandon a pending send: `signal` aborts, and the send's result
  is dropped when it comes. A press outside the dialog does not abandon it. Abandoning does not undo
  a request the server has already received, so reload what it may have changed (with Inertia,
  `router.reload()`). Settle the promise on every outcome: one that never settles leaves the dialog
  working until the user abandons it. With Inertia, settle in `onFinish` too, as a 500 or a lost
  connection calls neither `onSuccess` nor `onError`:

  ```tsx
  onConfirm={(reason, { signal }) =>
    new Promise((resolve, reject) =>
      router.post(url, { reason }, {
        onCancelToken: (token) => signal.addEventListener('abort', () => token.cancel()),
        onSuccess: () => resolve(undefined),
        onError: (errors) => reject(errors), // the errors bag: errors.reason shows by the reason
        onFinish: () => reject(new Error("That didn't work. Try again.")), // ignored once settled
      }),
    )
  }
  ```

- Reject a validation failure with the reason's message. axios, ky and ofetch reject a 422 with an
  `Error` whose words say only that the request failed, so map the 422 to its body, whose
  `errors.reason` holds the message (with ky, `await error.response.json()`; with ofetch,
  `error.data`):

  ```ts
  try {
    await axios.post(url, { reason }, { signal });
  } catch (error) {
    throw isAxiosError(error) && error.response?.status === 422 ? error.response.data : error;
  }
  ```

- Reject any other refusal with words that say why: an `Error`, a string, or a body whose own
  `message` says it, as a Laravel 422's body does for an error on another field (such as `from`).
- A refused send shows, in order: the reason's message the rejection carries (Inertia's errors
  bag, `{ reason }`, or a Laravel 422's body, `{ errors: { reason: ['…'] } }`); `error`, if it
  changed since the send; the rejection's own words (an `Error`'s message, a string, or a plain
  object's `message`); and last "That didn't work. Try again." Only an object's own properties
  count, never ones it inherits.
- `error` is the host's message about the reason, such as Inertia's `errors.reason`. Only a message
  that changes after this opening has sent is its own: one set before then belongs to an earlier
  opening, an abandoned send or another action, and never shows. A message that comes while a later
  send is pending, or after it is refused, cannot be told from that send's, so a host that does not
  abort its request on `signal` drops a late result itself:

  ```ts
  onError: (errors) => {
    if (!signal.aborted) setErrors(errors);
  },
  ```

- `keepOpen` keeps the dialog open after a resolved send, its reason emptied for another, as for
  notes added one after another; its status says "Sent.", and a press before the emptied reason is
  touched sends nothing. Cancel, Escape and the close button close it.
- Each opening starts afresh, and focus goes to its reason, even when it reopens as it fades out.
  A host that closes the dialog during a send abandons it, as above.
- A press on what opens it, its trigger or a button beside it, as it fades out opens it again, and
  it stays open. Radix closes a dialog for a press outside it when the press's click is over, and
  the page under a modal dialog takes presses again as the dialog fades out, so that click has
  already opened it again. A modal `Dialog` or `Sheet` (modal by default), and `DocsSearch`,
  therefore take a press outside as one only when it began while they were open. A non-modal one is
  left as Radix has it: Radix lets a press on its trigger through, and a press elsewhere as it
  fades out leaves focus where the press put it.
- Opened again once its overlay has faded out (150 ms) and while its content still fades (200 ms),
  it is drawn over its overlay, as on any opening, and takes presses. `DialogContent`,
  `SheetContent` and `DocsSearch` draw the overlay and the content in one portal, so the overlay
  stays under the content whichever fades out first. Radix's `DialogPortal`, still exported, gives
  each child a portal of its own: an overlay that mounts again there is drawn over the content.
- `defaultReason` is the reason each opening starts with (empty when absent), with the caret after
  it. It is read as the opening starts, so a change while the dialog is open does not reach the
  reason; nothing else from an earlier opening does either. A host that closes the dialog when the
  server refuses another field, and shows the errors on its form, passes the reason it sent, so the
  next opening holds it. When the server refuses the reason itself, reject with the errors bag
  instead, so the dialog stays open and says why: the next opening would hold the reason with no
  message, as a message from before an opening sends never shows in it.

  ```tsx
  const [reason, setReason] = useState('');

  <ReasonDialog
    open={open}
    onOpenChange={setOpen}
    defaultReason={reason}
    title="Save a new version"
    confirmLabel="Save"
    onConfirm={(sent) =>
      new Promise((resolve, reject) =>
        router.post(url, { ...form, reason: sent }, {
          onSuccess: () => setReason(''),
          // The reason refused: the dialog stays open and shows why. Another field refused: the form shows it.
          onError: (errors) => (errors.reason ? reject(errors) : setReason(sent)),
          onFinish: () => resolve(undefined), // after onError, so a rejection stands; otherwise the dialog closes
        }),
      )
    }
  />;
  ```

  With `keepOpen`, a resolved send still empties the reason.
- `minLength` (at least 1) and `maxLength` count the trimmed reason in characters (code points),
  as Laravel's `min:` and `max:` count a string; `maxLength` also shows a counter.
- Characters that draw nothing (zero-width spaces and joiners, direction marks and other format
  characters, variation selectors, the Hangul fillers, control characters other than the tab and
  the line breaks, and the blank braille pattern) do not fill a reason or count towards
  `minLength`, so a reason of only those is blank. They still count towards `maxLength` and its
  counter, so when the counter shows the minimum met but the visible characters fall short, the
  message says so: "Give a reason of at least 20 characters. Characters that draw nothing, such as
  emoji joiners, don't count." The reason is sent as typed, trimmed. Apply the same rule on the
  server, as a request can skip the dialog.
- The reason grows with its text to 16rem or 35% of the window's height, whichever is less, then
  scrolls, so a long paste keeps the title and the buttons on screen.
- It keeps its own open state from a `trigger` element or `defaultOpen`, or takes `open` and
  `onOpenChange`. With no trigger element (`false` and `null` included), it gives focus back to
  the element that had it as the dialog opened; `onCloseAutoFocus` lets the host move focus
  elsewhere instead.
- `title`, `confirmLabel`, `cancelLabel`, `reasonLabel` and `placeholder` set its words. `labels`
  sets the words it writes itself, for an app in another language; each one left out stays English.
  `ReasonDialogLabels` lists them with their English: `close` (the close button's name), `failed`,
  `working` and `sent` (the statuses a screen reader reads), and, as functions of the numbers they
  hold, `counter(length, maxLength)`, `tooLong(maxLength)` and `tooShort(minLength,
  invisibleNote)`. The limits come as numbers, whatever the host passed. When characters that draw
  nothing make up the counter, `tooShort` gets the `invisibleNote` (null otherwise), and joins it
  as its language joins sentences; the English adds it after a space. A `tooShort` that leaves its
  second argument out drops the note:

  ```tsx
  labels={{
    counter: (length, maxLength) => `${length} caractères sur ${maxLength}`,
    tooShort: (minLength, invisibleNote) =>
      (minLength > 1 ? `Au moins ${minLength} caractères.` : 'Donnez une raison.') + (invisibleNote ? ` ${invisibleNote}` : ''),
    invisibleNote: 'Les caractères qui ne s’affichent pas ne comptent pas.',
  }}
  ```

## Empty states, hinted inputs and record headers

Three small pieces of a record's pages, from the main entry. Each writes only the words it is
given.

```tsx
import { Badge, Button, EmptyState, HintedInput, RecordHeader } from '@dashworthy/ui-react';
import { Bot, Plus } from 'lucide-react';

<ManagedDataGrid
  {...grid}
  empty={
    <EmptyState
      icon={Bot}
      title="No active workers"
      description="A worker is the model, tools and instructions an agent stage runs with."
      action={<Button onClick={openAdd}><Plus />Add worker</Button>}
      testId="workers-empty"
    />
  }
/>;

<HintedInput
  id="name"
  label="Name"
  hint="Unique among workers."
  value={name}
  onChange={setName}
  error={errors.name}
  disabled={saving}
  maxLength={255}
/>;

<RecordHeader
  title={worker.name}
  badge={worker.retired && <Badge variant="secondary">Retired</Badge>}
  description={`Worker · version ${latest.number}, saved by ${latest.savedBy}`}
  actions={<Button variant="outline" onClick={retire}>Retire</Button>}
/>;
```

- `EmptyState` is what an empty list says, such as a grid's `empty` slot: a lucide `icon` in a
  muted tile, hidden from a screen reader, the `title`, the `description` in muted text, and an
  optional `action` under them. Its words are centred and wrap. `testId` sets its `data-testid`.
- `HintedInput` is one line of text with its `label` above, its `hint` below, and its `error`
  under the hint. The input is described by the hint and the error (`<id>-hint` and
  `<id>-error`), and marked `aria-invalid` while `error` is given. It is controlled: `onChange`
  gets the new text, and `value` is what it shows. `disabled` and `maxLength` go to the input.
- `RecordHeader` is a record page's heading row: `title` as the page's `h1`, with `badge` beside
  it; `description` in grey below; and `actions` at the right, which wrap under the name on a
  narrow screen.
- `EmptyState` and `RecordHeader` take a `className` for their outer element.

## Version history

`VersionHistory` (from `@dashworthy/ui-react/versions`) lists the saved versions of something
kept in numbered versions, such as a worker, a prompt or a flow, newest first. Each version shows
its number, who saved it, when (how long ago, and the date and time in the adapter's `timezone`),
why, and, when given, how many runs used it. It needs a `UiAdapterProvider` above it, for that
timezone.

```tsx
import { VersionHistory } from '@dashworthy/ui-react/versions';

<VersionHistory
  versions={flow.versions} // { number, author, savedAt, reason, runCount? }[]
  published={flow.published_version} // a number, or null when none is published
  pointerLog={flow.pointer_moves} // { kind, from, to, by, at, reason }[]
  onView={(version) => router.visit(show(flow, version.number))}
  onCompare={(older, newer) => router.visit(compare(flow, older.number, newer.number))}
  onPublish={(version, reason, { from, signal }) =>
    publish(flow, version.number, { reason, from }, { signal }) // a Promise
  }
  onRollback={(version, reason, { from, signal }) =>
    rollBack(flow, version.number, { reason, from }, { signal })
  }
  reasonError={errors.reason}
/>;
```

- `savedAt` and a move's `at` take an ISO 8601 string (with no offset it is UTC, as Laravel stores
  it), epoch milliseconds (not seconds) or a `Date`. A time it cannot read, or one a `Date` cannot
  hold, is left out.
- Leave `published` out for something with no published pointer (a worker or a prompt): no version
  is marked, and there is no publish or roll back. With it, the published version is marked
  Published and the versions newer than it Draft; with `null`, every version is a draft.
- Each action shows only when its callback is given. Publish is offered on a draft and roll back
  on a version older than the published one; the published version offers neither. Both open a
  `ReasonDialog`, and a refusal shows in it as that dialog's `onConfirm` describes. After a publish
  or roll back, or when the dialog closes on a version that no longer offers its action, focus goes
  to the version's row, which draws a solid outline as it has focus.
- Confirm checks the action again: a version no longer newer (to publish) or older (to roll back)
  than the published one, or an action whose callback the host has taken away, is refused in the
  dialog, and nothing is sent. `onPublish` and `onRollback` also get `{ from, signal }`. `from` is
  the published version the dialog names ("Version 3 replaces version 2"; null for none): send it,
  so the server can refuse a move when its pointer is no longer `from` (a compare-and-set). If
  `published` has moved since the dialog opened, Confirm is refused once ("The published version is
  now version 1."), the dialog names the new version, and the next Confirm sends it as `from`.
  `signal` aborts when the user abandons the send.
- When the server refuses a compare-and-set, reject with words, so the dialog can say why: an
  `Error`, a string, or a Laravel 422's body, whose `message` holds the first error. An Inertia
  errors bag shows only its `reason`, so reject a refused `from` as
  `reject(errors.from ? new Error(errors.from) : errors)`. After an abandoned send, reload the
  versions: its request may still have moved the pointer.
- `reasonError` reaches only the dialog open as it changes, once that dialog has sent: a message
  left from an earlier action, or one that comes late from an abandoned send, never shows in
  another. A late one can still show while a later send is pending, or after it is refused, so
  drop it with `if (!signal.aborted)` when the request is not aborted.
- Authors, movers and reasons are isolated (`<bdi>`), so a name that ends in a direction mark
  cannot reorder the time that follows it. Version numbers are always drawn as numbers, so a
  host's unchecked string cannot carry a direction mark into a label, the compare hint or the
  dialog. A reason with no visible characters is left out, as `ReasonDialog` counts it blank.
- Compare: tick two versions and choose Compare; `onCompare` gets the older one first. A ticked
  version that leaves `versions` is no longer ticked.
- There is no delete: a version a run used is kept.
- `pointerLog` adds a Publishing history of each publish and roll back, newest first, to the
  millisecond. Moves at the same moment show the one given later first, so send them oldest first.
- `hasMore` and `onLoadMore` add Load more versions. While its promise (or any thenable) is
  pending the list is busy. Resolve it once the older versions are in `versions`: focus then goes
  to the first of them. A rejection's message shows by the button, which stays to try again.
- `heading` and `headingLevel` set the list's heading (`Versions`, level 2); the publishing
  history's heading is one level below.
- Relative times count whole units: "1 day ago" is 24 hours, not the day before. They are read once
  the list has mounted and again each minute, so a server render and its hydration agree; until
  then only the date and time show. A client-only app's first paint has no relative times either:
  they appear a moment later. `now` fixes the time they count from and shows them on the first
  paint.
- `labels` sets every word the history writes, its dialog's included, for an app in another
  language; each one left out stays English. `VersionHistoryLabels` lists them with their English.
  A word with a number is a function of it, and the number always comes as a number. `savedBy` and
  `movedBy` get the name already isolated, as a node to place in the node they return, not to write
  into a string. `relativeTime(thenMs, nowMs)` and `dateTime(ms, timeZone)` write the times (the
  `InFrench` story writes them with `Intl`). A button's text and its name are two words, such as
  `publish` ("Publish") and `publishVersion(n)` ("Publish version 3", also the dialog's title and
  confirm): give both, and keep the text in the name, for those who say what they see to press it.
  `cancel`, `reason` and `reasonDialog` (as `ReasonDialog`'s `labels`) word the dialog:

  ```tsx
  labels={{
    savedBy: (author) => <>Enregistrée par {author}</>,
    publish: 'Publier',
    publishVersion: (n) => `Publier la version ${n}`,
    reasonDialog: { failed: 'Cela n’a pas fonctionné. Réessayez.' },
  }}
  ```

### Version timeline and compare

`VersionTimeline` and `VersionCompare` (from `@dashworthy/ui-react/versions`) draw a record's
versions as a diff on top and its history below: Changes compares two versions, and Versions
lists them on a rail, where pressing one compares it. Both hold no versions and no state of their
own but Load more's: the host keeps From, To and the layout, and gives each side's text.

```tsx
import { VersionCompare, VersionTimeline } from '@dashworthy/ui-react/versions';
import { diffLines } from '@dashworthy/ui-react/diff';

const [{ from, to }, setPicked] = useState({ from: latest - 1, to: latest });
const [mode, setMode] = useState<VersionCompareMode>('unified');
const option = (v: Version) => ({ value: v.number, label: `Version ${v.number}` });

<VersionCompare
  fromOptions={[...versions.map(option), { value: 0, label: 'Empty' }]}
  toOptions={versions.map(option)}
  from={from}
  to={to}
  onFromChange={(value) => setPicked({ from: value, to })}
  onToChange={(value) => setPicked({ from, to: value })}
  oldText={textOf(from)} // '' for Empty
  newText={textOf(to)}
  mode={mode}
  onModeChange={setMode}
/>;

<VersionTimeline
  items={versions.map((v) => ({
    number: v.number,
    title: `Version ${v.number}`,
    byline: `${v.savedBy} · ${ago(v.savedAt)}`,
    reason: v.reason,
    changes: diffLines(textOf(v.number - 1), textOf(v.number)), // { added, removed }
  }))}
  from={from}
  to={to}
  onPick={(number) => setPicked({ from: number - 1, to: number })}
  hasMore={page.next_page_url !== null}
  onLoadMore={loadNextPage} // a Promise
/>;
```

- `VersionTimeline` lists `items` newest first, each a button with its title, a From or To tag,
  its lines added and removed (+N −N, which a screen reader hears as `3 added, 1 removed`), its
  byline and its reason. The host writes the title and byline, in its own words and time zone.
  The version compared to is pressed (`aria-pressed`). The dots from just after From up to To
  are filled, and From's is ringed, whichever way round they are. Pressing a version calls
  `onPick` with its number, the pressed one too; the host chooses what to compare it with.
- Load more shows while `hasMore` and `onLoadMore` are both given. Its promise should settle once
  the older versions are in `items`: focus then moves to the first of them. While it is pending
  the button is disabled with a spinner, and a rejection shows `loadFailed` by it, as an alert,
  until the next try.
- `VersionCompare` is a bordered block whose header holds the From and To selects, the lines
  added and removed, and a Unified / Side by side group, each button pressed for its layout. The
  body draws every line, with no unchanged run folded, on the diff entry's `diffLines`, and
  tints and underlines the changed words (`markChangedWords`, and `pairChanges` side by side).
  A value no option names is called by its number. From and To on one version say "No changes:
  these are the same version.", and two versions with one text "No changes."
- A hidden character in either text is drawn as a marker with its code point (`U+202E`) in its
  place, never as itself, and a note above the diff names each version that holds one, once:
  a C0 control but tab, line feed and carriage return, DEL and the C1 controls, the soft hyphen,
  U+061C, U+180E, U+200B to U+200F, the bidirectional embeddings, overrides and isolates
  (U+202A to U+202E, U+2066 to U+2069), U+2060 to U+2064, the byte order mark and the tag
  characters. This set is not CodeView's and DiffView's: it marks a joiner wherever it is, and
  leaves out the variation selectors and the other default-ignorable code points.
- `labels` sets every word each writes, for an app in another language, or a host's own words,
  such as a `holdsHidden` that says what the app does with such characters. Each one left out
  stays English: `VersionTimelineLabels` and `VersionCompareLabels` list them. A count comes as a
  number, and a version's name as the option's `label`. The `InFrench` stories give them all.

## Headless hooks

`@dashworthy/ui-react/headless` builds the `{ filter_sets, sorts }` payload that the
[`dashworthy/visualizations`](https://github.com/dashworthy/visualizations) data endpoints accept.
It renders nothing and sends nothing: you own the UI, and you send the body. The grid and widgets
use the same hooks and operators; reach for the hooks only when they do not fit.

To send the body, `useVisualizationData` posts it through the adapter. No headless entry has it:
it is in the main entry, `@dashworthy/ui-react`, so importing it brings in the UI library and its
dependencies, and it needs a `UiAdapterProvider` above it (it throws without one).

- `useFilterSetBuilder`: build one filter set (filters and an `and`/`or` operator).
- `useFilterSetManager`: hold a list of filter sets.
- `useSortManager`: build the ordered sort list.
- `FilterOperator`, `FilterSetOperator`, `SortOperator` and the `FILTER_OPERATORS`,
  `FILTER_SET_OPERATORS`, `SORT_OPERATORS` arrays; the payload types (`FilterSetPayload`,
  `SortPayload`, …); and the `create*` and `serialize*` helpers for use without the hooks.

```tsx
import { FilterOperator, SortOperator, useFilterSetManager, useSortManager } from '@dashworthy/ui-react/headless';

const filters = useFilterSetManager();
const sorts = useSortManager();

const setId = filters.addFilterSet();
filters.addFilter(setId, { field: 'column_Name', operator: FilterOperator.Contains, value: 'acme' });
sorts.addSort({ field: 'column_Joined', operator: SortOperator.Desc });

const body = { ...filters.toPayload(), ...sorts.toPayload() };
```

A field is a prefix plus the alias a visualizable was declared with, never its query expression:
`Text::make('users.name', 'Name')` is `column_Name`. Take fields from the schema; the server
skips a field it does not know without an error, so `column_users.name` filters nothing.

A filter set must hold at least one filter before you send it: the API rejects an empty
`filters` array. Pass a fields interface as the hooks' type argument (each schema `field` mapped
to its value type) to have `field` autocomplete and `value` checked per field.

This repository's
[`building-visualization-queries`](skills/building-visualization-queries/SKILL.md) skill (in
`skills/`, not part of the installed package) is the full guide: field names for grids, charts,
metrics and floating filters, what each endpoint reads, sending through the adapter, and the
operator reference.

## Docs

`@dashworthy/ui-react/docs` holds the components of a documentation site. A site writes its pages as
JSX and uses these components for the parts that are more than text: code blocks, field tables,
diagrams, folder trees, lanes, terminal figures of an agent session, troubleshooting cards, the
sidebar, search and the "On this page" list. They share links that go through the site's router, the
figure frame, the terminal window and the article styles in `docs.css`. Each component has stories
under **Docs** in Storybook. The hooks that animate the docs' figures and terminals as they scroll
into view serve the docs' own components, which draw what they give back, so the entry does not
export them.

### Article styles

Install `@tailwindcss/typography` (see [Install](#install)). Import
`@dashworthy/ui-react/docs.css` after Tailwind and the theme, and give each article
`prose docs-prose`:

```css
@import 'tailwindcss';
@import '@dashworthy/ui-react/theme.css';
@import '@dashworthy/ui-react/docs.css';
```

```tsx
<article className="prose docs-prose">{page}</article>
```

`docs.css` loads `@tailwindcss/typography` and tunes it to the docs colours below. Links are
underlined. A plain `<pre>` is drawn in the terminal's colours. Most classes you give an element of
the article, such as `mt-0` on a heading, `p-0` or `text-sm`, win over the article's style. `m-*`,
`mx-*` and `my-*` do not: Tailwind sorts them before the article's style, so the article's margins
win over them. Set an element's margins with `mt-*` and `mb-*`.

A wide table scrolls sideways in its own frame. Wrap it in a `div.table-wrap`, and make the frame
reachable from the keyboard, so a reader without a mouse can scroll it: give it `tabIndex={0}`,
`role="region"` and an `aria-label`. It is outlined while it has focus.

```tsx
<div className="table-wrap" tabIndex={0} role="region" aria-label="The stage fields">
  <table>{rows}</table>
</div>
```

The article styles skip any element marked `not-prose` and everything in it, and nothing turns
them back on inside it. The docs components that draw themselves, such as the figure frame and the
terminal window, are `not-prose`. A component of yours that holds article text keeps `not-prose`
off its container, resets its own list and padding with utilities, and marks `not-prose` only the
parts that must not get article styles.

### Colours

The docs components are drawn light, in their own colours from the theme. Set any of them in your
own stylesheet's `:root` to restyle every component, such as the accent for a site's brand. The
theme sets them on `:host` too, so a shadow root that holds the CSS has them; there, set yours on
the host element:

| Token | Default | Used for |
| --- | --- | --- |
| `--docs-ink` | `#0a2540` | Headings and strong text |
| `--docs-body` | `#425466` | Body text |
| `--docs-accent` | `#4f46e5` | Links, markers, focus outlines and the current item |
| `--docs-surface` | `#f6f9fc` | Figure and panel backgrounds |
| `--docs-page` | `#fbfbfa` | The page behind the article |
| `--docs-line` | `#e3e8ee` | Borders and rules |
| `--docs-terminal`, `--docs-terminal-bar` | `#0b1324`, `#111b2e` | Code and terminal backgrounds |
| `--docs-font-heading` | the theme's sans font | Headings drawn by the components |

Each is a Tailwind colour too (`text-docs-ink`, `border-docs-line`, …) for a site's own pages.
In dark mode the components keep these light colours, and so does the article text. A site with a
`.dark` theme must paint `bg-docs-page` behind the article, or the dark page background leaves its
text unreadable.

### Links

The docs components never import a router. Give them yours with `DocsRouterProvider`: a link
component that takes `href`, and a `navigate` function. Without a provider, a link is a plain `<a>`
and navigating loads the page. Only web pages are followed: an `http` or `https` URL, a path, a
query or a hash. A link to anything else, such as `javascript:` or `data:`, draws as text that goes
nowhere and never reaches your link component, and `navigate` ignores it.

Only a page of your site, an href with no scheme or host of its own (a path, a query or a hash),
reaches your link component and your `navigate`, and they get the href as it was written. A
client-side router such as Inertia's fetches the page it is given, with the reader's tokens, so it
must never get another site's URL. Any other web page draws as a plain `<a href>`, and `navigate`
loads it with `location.assign`. That includes:

- a full URL, even one of your own site;
- an href that looks like a path but names a host, such as `//host` or `/\host`;
- an href with a scheme but no `//`, such as `http:host`, which an https page reads as
  `http://host`;
- an href that is a path only with the white space around it, such as `javascript:alert(1)` after a
  non-ASCII space, which a router that trims the href would read as `javascript:`.

Write links to your own pages as paths, not as full URLs. The link reads its address only from
`href`. It drops these props: `href` in any case other than the real prop's, such as `HREF`;
`xlink:href` and `xlinkHref` in any case, which an `<svg>` reads as the link; and `ping` in any
case, the addresses a click posts to. This holds for `DocsLink` and for the `Link` and `navigate`
that `useDocsRouter()` gives back.

```tsx
import type { ReactNode } from 'react';
import { DocsRouterProvider } from '@dashworthy/ui-react/docs';
import type { DocsLinkProps } from '@dashworthy/ui-react/docs';
import { Link, useNavigate } from 'react-router';

const RouterLink = ({ href, ...props }: DocsLinkProps) => <Link to={href} {...props} />;

function Docs({ children }: { children: ReactNode }) {
  const navigate = useNavigate();

  return (
    <DocsRouterProvider Link={RouterLink} navigate={navigate}>
      {children}
    </DocsRouterProvider>
  );
}
```

### Kept choices

A reader's choices, such as a code block's tab or a tutorial's finished steps, are kept in
`localStorage` with `useStored(key)`, and every component that reads a key follows a write to it,
in this tab and in others. On the server and before hydration a choice reads `null`, so a
prerendered page first shows the defaults.

## Problems

`ProblemsList` (from `@dashworthy/ui-react/problems`) shows why something cannot be saved: each
problem with its severity in words, grouped by the element it is about, under a heading that counts
them: `2 errors`, `1 warning` (warnings alone do not stop a save), or `3 problems: 2 errors, 1
warning`.

```tsx
import { ProblemsList, problemsFromErrors } from '@dashworthy/ui-react/problems';

const problems = problemsFromErrors(form.errors, (path) => locate(flow, path));

<ProblemsList problems={problems} onSelect={(target) => select(target.id)} wholeLabel="Whole flow" />;
```

A `Problem` is `{ severity, message }`, with what else you have:

| Field | Type | |
| --- | --- | --- |
| `severity` | `'error' \| 'warning'` | Shown as a word and an icon, never by colour alone. The list shows and counts any other level, or none, as an Error, which stops a save. |
| `message` | `string` | |
| `target` | `{ id, kind?, label }?` | The element it is about: a node, an edge, a form's field. Problems with the same `kind` and `id` are listed together, so a node and an edge can share an id. Leave it out for a problem about the whole. |
| `field` | `string?` | Which of the element's fields, shown before the message (`To: …`). |
| `line` | `number?` | Its line in the document's text, from 1. |
| `path` | `string?` | The error bag's path it came from. |
| `id` | `string?` | Your own key for it. It need not be unique: the list keys its rows by their place, and by the id only when it is text or a number. `problemsFromErrors` gives `["<path>",<n>]`. |

- **From an error bag.** `problemsFromErrors(errors, resolve)` takes a bag of dotted paths to
  messages, as Inertia hands a page its `errors` (`{ 'stages.2.routes.0.to': '…' }`), and gives a
  problem per message, in the bag's order. A bag may be an object or an array. Your `resolve(path)` answers
  `{ target, field?, line?, severity? }` for each path, and `null` for a path it does not know:
  that error is kept, about the whole, never dropped. Severity is `error` unless `resolve` says
  otherwise. The walk's rules:
  - A named error bag is walked into dotted paths: `{ createFlow: { name: '…' } }` gives
    `createFlow.name`. So is an object in an array, with its index as a segment:
    `{ stages: [{ name: '…' }] }` gives `stages.0.name`. Each message in an array is a problem at
    the array's own path.
  - A bag that is an array gives its messages about the whole, at the path `''`, which is not
    resolved: `['The flow could not be saved.']`. Objects in it are walked as above, so a GraphQL
    error list, `[{ message: '…' }]`, gives `0.message`.
  - Only messages that are text, and not empty, are kept.
  - The bag is walked 32 levels deep. The messages deeper than that are counted in one problem
    about the whole: `3 more errors are nested too deep to show.` An array of messages at the 32nd
    level is kept, as its messages are at its own path.
  - A bag that gives no problem, but is or holds a value that is not a message (a number, `true` or
    `false`, an empty string, a date, or a bag that is a string), gives one problem about the whole:
    `The server refused this, with errors that cannot be shown.` So a refused save never says No
    problems. A bag that is or holds only `null`, `undefined` and empty objects or arrays gives none.
  - An object met a second time, in a cycle or shared under two keys, is walked once, under its
    first path. JSON never shares an object, so only a bag built in code meets this.
- **Order.** Groups follow the order each element first appears in `problems`, and problems keep
  their order within a group, so sort them as you want them shown. Problems about the whole form
  one group, named by `wholeLabel` (`General` by default).
- **Data from JSON.** An entry of `problems` that is not an object, such as `null`, a hole, a
  number or a string, is left out of the count and the rows. A kind, label, field or message that
  is not text is not drawn.
- **Selecting.** With `onSelect(target, problem)`, a problem about an element is a button that you
  answer by selecting the node or edge or focusing the field. It is named, with `aria-labelledby`,
  from the text drawn for it: its severity, the element's name above it, its field and message, and
  its line (`Error Route review → ship: To: No stage is named ship.`). So the element's name is
  drawn once for its group, not once in each button. Without `onSelect`, problems are text. A
  problem about the whole is always text.
- **Text.** Each kind, label, field and message is drawn isolated (`dir="auto"`), so a
  right-to-left name cannot reorder the text beside it. Every character that draws as nothing in
  them (each default-ignorable code point, such as a zero-width space, an invisible operator or a
  variation selector, and each bidi control) shows as a mark, such as `⟨U+202E⟩`, so a name cannot
  turn a message round or pass for another. So does each control character (C0, DEL and C1, NEL
  included) other than tab, line feed and carriage return, which draws as a gap a screen reader
  does not read. Spaces other than U+0020, such as a narrow no-break space, are left alone. A joiner
  that shapes the text is left alone, unmarked:
  - a ZWJ or ZWNJ between two letters of one joining script (Arabic, Syriac, N'Ko, Mongolian,
    Devanagari, Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam, Sinhala,
    Myanmar or Khmer), as in the Persian `می‌خواهم` or the Sinhala `ශ්‍රී`, but never one next to
    Latin, Greek, Cyrillic, a digit or punctuation;
  - a ZWJ between two emoji, as in 👩‍💻;
  - a VS15 or VS16 right after an emoji, and a VS16 in a keycap;
  - a Malayalam ZWJ after a virama on a Malayalam letter at the end of a word, and a ZWNJ after an
    Arabic letter with a haraka, before another letter of the Arabic script.

  A budget keeps each piece short, and its cost bounded, whatever it holds. Only the first 10,000
  code units of a piece are read; a longer piece is cut there with `…`, and a count that stops
  there is a lower bound, `⟨U+200B ×10,000+⟩`. A run of one character is one mark with a count,
  `⟨U+200B ×9,000⟩`. At most 20 marks are drawn in a piece; where the next would be, one mark
  counts the rest that is read, `⟨5 more hidden⟩`. Each piece is cut to 500 characters, ending in
  `…`, never inside a mark or a character. `markHiddenCharacters(text)` does all this, for your
  own text.
- **Line markers.** `problemLineMarkers(problems)` gives `{ line, severity, message }` for each
  problem with a line, its field before its message, for a text view's markers. A line counts
  only when it is a whole number from 1, here and in the list. Each message is marked and cut as
  the list's text is. A field or message that is a number is written as its digits, and any other
  value that is not text counts as none; a problem with neither gives no marker.
- **Folding.** The heading folds the list (`collapsible`, on by default; `defaultOpen`, or `open`
  and `onOpenChange` to hold it yourself), and the count stays in view.
- **Long lists.** The list draws the first 500 problems, counted across the groups, and a
  `Show 500 more` button under them draws 500 more at each press. The heading still counts every
  problem, and a note beside the button says how many are drawn: `500 of 10000 shown`. Focus stays
  on the button, and the live region says the new note, `1000 of 10000 shown`, as the button's
  name does not change. When the button goes, focus goes to the first new problem.
- **Empty.** With no problems, the heading says No problems, or with `empty="hidden"` nothing
  shows: only the screen-reader live region is drawn, in a box that takes no space and drops your
  `className`.
- **Announcing.** A polite live region reads the count out each time it changes, and never again
  for a draw that leaves it the same. Nothing is read on the first render or at hydration, so a
  page that loads with problems is not talked over while the page itself is read. So keep the list
  mounted, with `empty="hidden"` if you show it only after a failed save: the change from none to
  the save's problems is then announced, and so is going back to none.

| Prop | |
| --- | --- |
| `problems` | The problems, in the order to show them. |
| `onSelect` | Called with a problem's target and the problem on click, Enter or Space. |
| `empty` | `message` (default) or `hidden`. |
| `collapsible`, `defaultOpen`, `open`, `onOpenChange` | Folding, as above. |
| `headingLevel` | 2 (default) to 6, to fit your page's outline. |
| `wholeLabel` | The name of the group about the whole. |
| `className` | Classes for the list's outer box, such as its margin. Dropped while `empty="hidden"` shows nothing. |

### Field tables

`FieldTable` reads a Required column and a Default column as text, in any case, so write their
cells as plain strings:

- In a Required column, `yes` or `required` marks the field required. Anything else, such as `no`,
  does not.
- In a Default column, `none`, `no`, `—`, `-` or an empty cell means no default. `required` means
  no default too, and marks the field required. Any other default, such as `<code>24h</code>`,
  shows under the field.

The filter reads each row's text from the page, so a row needs no text of its own. A row opens
another table of the page in place when you give it `nested`: define that table's rows once, and
use them for both. An open table stays with its row as the rows change, by the row's `id`.

Its in-page links, each row's link icon and an open table's "Go to the section", work inside a
shadow root too, where a browser finds no fragment. The table scrolls to the row or section, puts
its hash in the address, and marks it with `data-targeted`, which highlights a row as `:target`
does. A hash in the address when the table is drawn, or after Back, marks and scrolls to its row.

### Command filters

`CommandFilter` lists every command of a CLI, with a text filter and a toggle for each group. A
row whose `href` is a hash, such as `#loom-next`, links to a section of the same page, and any
other `href` goes through the host's router. Those in-page links work inside a shadow root too,
where a browser finds no fragment: the row scrolls to its section in the same root, and puts the
hash in the address.

### Glossary terms

Put `TermCards` around the article, with the glossary and the address of its page. In the
article, `<Term name="gate">gates</Term>` is a bold link to the glossary, underlined with dots, and
hovering or focusing it opens the word's card. The card sits right after its term in the page, so
Tab goes on from the term into the card's links. A word the glossary does not have is bold only.

```tsx
<TermCards terms={glossary} glossary="/docs/getting-started#words-youll-see">
  <article className="prose docs-prose">{page}</article>
</TermCards>
```

### Tutorials

A tutorial page wraps its article in `TutorialProvider` with `progressKey(version, page)`, and
heads each step with `StepHeading`, which has a "Mark as done" button named for its step, such as
"Mark as done, step 2". A site that shares its origin with another site's docs passes its own name
too, as `progressKey(version, page, 'loom')`, so the two keep their progress apart.

Read the steps done with `useProgress(key)` for the "On this page" rail and its `ProgressBar`.
Count only the page's own steps: what is kept can still hold the id of a step since renamed.

```tsx
const [done] = useProgress(key);

<ProgressBar done={steps.filter((step) => done.includes(step.id)).length} total={steps.length} />
```

In an article, `TutorialIntro` keeps its labels out of the article styles and resets its list,
while what you give it keeps them, so its links and code look like the rest of the page.
`ProgressBar` and `PageFooter` are `not-prose`.

### On this page

`OnThisPage` lists a page's headings from `toc` and marks the one in view: the last heading
scrolled up past the top, or the last heading once the page is scrolled to its end. It follows the
page's scroll, or the scroll of the element that holds the headings, and measures at most once a
frame. On a tutorial, pass `done` from `useProgress(key)`: each step shows its number, or a check
once done, under a `ProgressBar`.

### Sidebar

`DocsSidebar` draws each page with a plain page icon. Give pages their own with `icons`, a map
of page slug to an icon component, such as `{ gates: ShieldCheck }` from `lucide-react`.

Every group starts open. A group the reader closes stays closed for the version, kept under
`sidebarKey(version)`, except the current page's group, which opens on each new page. Every copy
of the sidebar on a page, such as a desktop one and a mobile one, follows the reader's choices. A
site that shares its origin with another site's docs passes `site`, such as `site="loom"`, so the
two keep their choices apart.

### Search

`DocsSearch` searches a version's page titles, groups and headings. Pass `pages`, each with its
`title`, `group`, `url` and `headings` (each a `title` and a `url` with its hash). The button opens
it, and so do ⌘K and Ctrl+K. The button shows the reader's own keys, and before hydration it shows
⌘K. A result matches when every word typed is in its title, and titles that start with the query
come first.

```tsx
<DocsSearch pages={searchPages} version="0.x" />
```

A page can hold several copies, such as one in the header and one in a mobile menu. One ⌘K opens
one copy's dialog: the copy whose button is on screen, as a copy hidden with `display: none` has
none, or else the first. Set `listen={false}` on a copy that must never open on ⌘K. Picking a
result goes there through the router's `navigate`, which follows only web pages, so a result
whose URL is `javascript:` goes nowhere. The dialog is drawn light, in the docs colours, like the
other docs components. In a shadow root, the dialog opens inside that root, where the docs CSS and
the host's `--docs-*` colours are, and works as it does in the document: focus starts in the search
box, Tab stays in the dialog, the results scroll, and the rest of the root is hidden from assistive
technology while it is open.

### Version select

`VersionSelect` shows "Version 0.x" for the version being read, on the server too, and lists
`versions`, each with the URL of the same page in that version, or `null` when it has none. A
version with no URL is listed but cannot be picked. Picking one goes there through the router's
`navigate`, which follows only web pages. The list marks the latest version, and is drawn light.
In a shadow root, the list opens inside that root, where the docs CSS is, and works as it does in
the document: focus starts on the version being read, ↑ and ↓ move one version at a time, and the
rest of the root is hidden from assistive technology while it is open.

### Shell blocks

`ShellCode`, `ShellInline` and `ShellCommandLine` colour a command's first word, flags, strings,
run ids and comments. To colour your CLI's subcommands too, name it once with `ShellCliProvider`
(or pass `cli` to one block):

```tsx
const loom: ShellCli = {
  name: 'loom',
  subcommands: ['start', 'next', 'advance', 'status'],
  groups: { gate: ['approve', 'reject'] },   // `loom gate approve`
  pairFlags: ['--record'],                    // `--record result=pass`
};

<ShellCliProvider cli={loom}>{page}</ShellCliProvider>
```

In a console block, a line that starts with `$ ` is a command and the lines after it are its
output. A command goes on to the next line after a trailing `\`, `|`, `||` or `&&`, and over a
heredoc's lines to its end word. `shellCopyText` gives what Copy copies: the commands without their
prompts or output. Lines may end in `\n`, `\r\n` or `\r`.

### Code blocks

`CodeBlock` takes `code` and `lang`, or `tabs`. A shell or console block draws as a terminal (see
Shell blocks) and never reaches Shiki. Any other is coloured by Shiki's core and its JavaScript
regex engine, which load in the browser the first time a block needs them, with one grammar per
language: YAML, JSON, Markdown, TypeScript, TSX, JavaScript, PHP and Python. Other languages show
plain. (`HighlightedCode` on its own colours a shell language, or `shellscript`, with Shiki's shell
grammar.) A grammar or Shiki itself that fails to load is tried again by the next block.

A reader's tab choice (TypeScript, say) is kept under `docs-tabs` and shows on every block with that
tab; a tab picked on one block shows there until a choice is kept after it, so a tab without a label
can be picked too. Every tab's panel stays mounted, so a console tab types once per page load. Copy
says Copy failed where the browser gives no clipboard, as on plain http.

Each control draws the docs focus, `FOCUS.ring`: a 2px white ring inside a 2px solid `docs-accent`
outline. On the terminal, where the accent is under 3:1, the white ring carries it. A tab's panel
draws a 2px sky-400 outline inside its edge, as the block clips what is outside it. Tab moves onto
the shown tab, and the arrow keys, Home and End move between tabs, in a shadow root too.

### Compare

`Compare` shows the wrong way and the right way side by side, or stacked on a phone. Each side
takes `lang` and `code`, a `title`, which may be React content, and a `file` to show over the code:

```tsx
<Compare
  wrong={{ title: 'Without --handoff', lang: 'text', code: wrongRun }}
  right={{ title: 'With --handoff', file: 'notes/run.txt', lang: 'text', code: rightRun }}
/>
```

Each side is a figure named by its title, after the word Wrong or Right, so a screen reader hears
which side is which. A side without a title shows the word.

### Command cards

`CommandCard` reads its `usage` as `--help` writes it and offers a builder for it; the reader's
mode is kept under `docs-command-mode`. The builder checks `<url>` and `<n>` values. Add checks for
your own placeholders with `valueChecks`, such as `{ run: { test: /^r-\d+$/, want: 'a run id' } }`.

A usage of several lines, one for each form of the command, builds from the line that fits what
the reader gave: with `loom status <run> [--json]` and `loom status --all [--json]`, ticking `--all`
turns `<run>` off, and typing a run turns `--all` off. A field that is off stays in the tab order
and says why. The builder puts a value in single quotes unless it is a plain word, so a shell
expands nothing in it, `!` included, and says when an argument's value starts with `-`, which the
command would read as an option.

### Diagrams

A diagram takes its spec as text in `source`, in the small language that its parser reads, such
as `parseFlow` for a `FlowDiagram`. A spec that does not parse shows as plain text, under it the
line that fits no statement or what the flow lacks, such as a parallel stage with no branches. A
host that reads or builds a spec itself passes it as `spec`, which is checked the same way, and
can call `readFlow` (or `flowProblem` for a spec it built) in a test to check each diagram on its
pages.

The routes set the drawing, not the order of the lines: a stage goes a row below the stages that
lead to it, and a route back to a stage above is a dashed loop at the right. A route's label goes
on its line, or beside a loop's, with 6px clear of stages, group borders, arrowheads and other
labels. In a narrow figure, as on a phone, the drawing moves left to make that room, or a loop's
label goes over its arrow, on two lines if it must; a drawing wider than the figure scrolls. A
flow that would play for longer than 10 seconds plays faster. Screen readers read the flow as text:
each stage with its kind, and each route with its label.

```tsx
<FlowDiagram
  source={`caption: fig. 1 — the life of a run
start -> build [loom start]
build -> review [loom advance]
review -> build [loom advance, loop]
review -> end [the run ends]`}
/>
```

A `TerminalFigure`'s spec starts each window with a `window: <title>` line, and marks each line
with its kind, such as `$ ` for a command. Any other line is output. To print output that starts
like a mark or a spec line, such as `$ 5`, `# a heading` or `caption: none`, start it with `\`,
which is left out.

Each row of `TroubleshootCards` has an id made from its symptom, such as
`trouble-the-run-has-ended` for "The run has ended", so a link to that id opens the row and goes to
it, in a shadow root too, where the browser would not. A second row with the same id gets `-2`
after it.

## Code

`CodeView` (from `@dashworthy/ui-react/code`) shows code read-only, with line numbers and a Copy
button. Give it a `language` to colour the code; without one, it is plain text. The code and diff
views are not built to work inside a shadow root, as with the main entry's components.

```tsx
import { CodeView } from '@dashworthy/ui-react/code';

<CodeView
  code={yaml}
  label="review-and-ship.yaml, v7"
  language="yaml"
  wrapToggle
  highlightLines={[21, 22, 23]}
  scrollToLine={35}
  markers={[{ line: 35, severity: 'warning', message: 'The gate has no timeout.' }]}
  className="h-96"
/>;
```

- `label` names the code. It is shown in the header and is the code's accessible name.
- `scrollToLine` scrolls the view's own region (never the page) to a line and marks it as the
  current line, as a `#L35` link would. It scrolls when `scrollToLine` changes, or when its line
  first appears, and not again when only the code changes. The view never reads the URL: the host
  passes the line. It needs a bounded height to scroll in (see `className` below). A view that has
  no size yet, such as one in a hidden tab, scrolls once it gets one.
- A marker is a message pinned to a line, with a severity: `error`, `warning` or `info`. A line
  that is not a whole number counts as the whole number below it (2.7 is line 2). A marker outside
  the code, before line 1 or past the last line, is shown after the last line, on its own, with the
  line it points to, such as "Line 40 (past the end)". A line's messages show errors first, then
  warnings, then notes, each in the order given. At most 100 show under one line, then one row
  counts the rest and names their severities, such as "3 more messages on line 4: 1 error, 2
  notes", so a note can never push an error out of view.
- `copyable` (default `true`) shows Copy, which copies the real code. The button shows "Copied" or
  "Couldn't copy", and a screen reader hears which. When the clipboard API refuses the code, Copy
  tries the browser's copy command, from an off-screen box that holds the real code. That box sits
  inside the view, so inside any dialog's focus trap, where it can take focus. The copy counts only
  when the box's own copy listener ran and put the code on the clipboard; a copy event that went
  elsewhere would copy the page's selection, or nothing. When the copy does not count, a read-only
  box below the warning holds the raw code, selected, to copy by hand. It says that it holds any
  hidden characters as they are. It shows each line break as a new line (a textarea shows CR and
  CRLF as LF), but copying from it gives the real code, line breaks included. Escape in the box
  closes the box and gives focus back to Copy; inside a dialog, the dialog stays open.
- Selecting the code by hand copies what the view draws, not the real code: the line numbers,
  markers and messages are left out, and so are the hidden characters the markers stand for (and
  the whitespace a ⟨300 columns of whitespace⟩ marker counts). Past the view's budget of markers
  (see [Hidden characters](#hidden-characters)), what stands for hidden characters is plain text,
  and a selection copies it as drawn. Line breaks come out as LF. To copy the real code, use Copy.
- The view draws 5,000 lines: the first 5,000, or with a `scrollToLine` past them, the 5,000-line
  page that holds that line (lines 15,001 to 20,000 for line 20,000). When the code has more, a note
  above it says which lines are drawn, and how many messages are on lines not drawn yet. A "Show
  5,000 more lines" button after them draws more and moves focus to the first new line, and a "Show
  5,000 earlier lines" button before them draws the page before and moves focus to its last line.
- A line drawn wider than the view (without wrapping) ends in a small cue that stays at the
  region's right edge while the line runs on past it, so text pushed out of view by narrow
  characters, such as a dot every 39 spaces, is still signalled. Its title and screen-reader text
  say "Line 2 continues past the right edge (377 columns)". The view counts a line's columns when
  every character in it is ASCII, Latin, Greek, Cyrillic or a combining mark. A line with any other
  character, which can draw wider (such as U+FDFD or a CJK ideograph), it reads as the browser drew
  it, each time its rows change. It measures its own width before the first paint and on each
  resize, with one ResizeObserver, and a resize draws again only the rows whose cue comes or goes.
- `wrapToggle` shows a Wrap lines toggle, and `defaultWrap` starts wrapped.
- The view fills the height its `className` gives it, and scrolls inside.

The only language is `yaml`. `tokenizeYaml(text)` gives one list of tokens per line (keys, an
explicit key after `?`, on its line or the lines after it, too, strings, numbers, booleans, null, comments, anchors, aliases, tags,
block scalars and punctuation). It colours; it never parses or checks the YAML, so invalid YAML
still shows, coloured as well as it can be. It reads any text in time linear in its length, and joining a line's tokens gives the line
back.

### Hidden characters

Both views draw each character that is invisible or that controls the text as a small labelled
marker, such as ⟨U+202E⟩, instead of the character itself, and so a run of whitespace wide enough
to push the rest of a line out of view. That is every Unicode default-ignorable
code point (zero-width characters, bidirectional controls such as U+202E, which shows the text after
it backwards, variation selectors and tag characters), every control character (such as NUL), the
line and paragraph separators, and the interlinear annotation characters. So is every space other
than the plain space (U+0020), such as the no-break space (U+00A0) or the ideographic space
(U+3000), and the Braille pattern blank (U+2800): each looks like a space, but YAML and a shell do
not read it as one, so a `#` after it does not start a comment. Tab, LF and CRLF are not marked.
Such a character can make a changed line read as something else. A warning above the view says the
text has them, and Copy still copies the real text.

The views build on the same rule as `markHiddenCharacters` (see [Problems](#problems)), in
`src/lib/hidden-characters.ts`: what it marks, they mark, with its rules for joiners and selectors.
`MarkdownEditor` draws what that rule marks as dots too (see [Markdown](#markdown)).
They add what suits code and not prose, which that rule leaves alone: spaces other than U+0020, the
line and paragraph separators, the interlinear annotation characters, the Braille pattern blank, a
lone CR, wide runs of whitespace, and joiners in YAML keys, anchors and aliases.

- Each marker names its character in a title and to screen readers. A character with no name is
  named by its code point.
- A run of one character is one marker with a count, such as ⟨U+200B ×40⟩. A line draws at most 20
  runs, then one marker that counts the rest, such as ⟨+5 more⟩. A run of tag characters, a run of
  whitespace and a lone CR get their own past a line's 20 too, up to 200 runs in all on a line, a
  label or a message. Past those 200, one marker spells every tag character left on the line, such
  as ⟨tags (4,800, in 4,800 runs) “…”⟩, and the ⟨+N more⟩ marker counts the rest of its hidden
  characters and whitespace, which are left out, so the text after them stays in view. A run of
  whitespace left out is drawn as one space, so the words around it stay apart, and a line
  separator left out (U+2028, U+2029 or NEL, which some YAML parsers read as a line break) is drawn
  as a line break.
- The page can't stall, because past a budget everything is plain text. A view (a `CodeView`, or
  one `DiffView`) draws at most 2,000 markers (chips, buttons and popovers) in its lines. All the
  messages a `CodeView` draws share another 2,000, in the order it draws them, and each message
  draws at most 20 of those. A label draws at most 20. Only the markers drawn count: folded lines
  and lines not drawn yet take none, and a diff takes an unchanged line's markers once in one column
  and twice side by side. Past its budget, each run is drawn as plain, inert text in the same place:
  - a run of tag characters as ⟨tags: …⟩ with all the ASCII it spells;
  - any other run as its marker reads, such as ⟨U+200B⟩, ⟨U+200B ×3⟩, ⟨+5 more⟩ or ⟨300 columns of
    whitespace⟩.

  These are text nodes, with no button and no popover, so a payload past the budget can still be
  read, two different payloads draw differently, and the page stays small. As a line, a label or a
  message draws at most 200 runs, it holds at most about 200 of these, so a browser lays out even a
  megabyte line quickly (text like ⟨…⟩ comes from a fallback font, and a long line of it is slow to
  lay out; the ASCII a tag run spells is one text in one font, however long). The warning says how
  many runs are drawn as text, with one as a sample. Plain text such as ⟨U+200B⟩ looks like the same
  characters typed into the text; the warning says the view has drawn some.
- A view draws at most 5,000 lines (a diff, 5,000 rows after folding), then a "Show 5,000 more
  lines" button. A note above says how many are not drawn yet: in a diff, how many changed lines
  they hold, so a change is never left out without a word.
- A run of tag characters, while the budget lasts, is one marker that shows how many there are and
  the first 60 characters they spell, such as ⟨tags (114) “…”⟩. It is a button: it opens a popover
  with the whole text, drawn only while it is open. Its screen-reader name holds the first 200
  characters, then how many more. It has no title, so a screen reader reads that text once.
- A lone CR breaks the line, as YAML reads it, and is marked at the end of the line it ends.
- A run of spaces and tabs whose drawn width reaches 40 columns, with text after it on its line, is
  drawn as one marker, such as ⟨300 columns of whitespace⟩, so the text after it stays in view, in
  `CodeView` and in both diff layouts. A tab counts to the view's next tab stop (every 4 columns), so
  tabs, spaces and both mixed count together. A combining mark on a space or tab, such as U+0301,
  draws on it and takes no column, so it is part of the run: 39 spaces and a mark, eight times, are
  one run of 312 columns. A hidden mark, such as a variation selector, is marked on its own. Indentation counts too: YAML folds a more-indented line
  into the plain scalar above it, and a shell ignores the indent. A normal indent, up to 38 columns,
  and whitespace at the end of a line, which nothing follows, are drawn as they are. A line with such
  a marker sets off the warning.
- A variation selector inside an emoji, and a zero width joiner between two emoji (as in a family
  emoji), is left as it is and does not set off the warning: there it has a visible job. So is a
  zero width joiner or non-joiner between two letters of one script that joins or forms conjuncts
  with them: Arabic, Syriac, N'Ko, Mongolian, Devanagari, Bengali, Gurmukhi, Gujarati, Oriya,
  Tamil, Telugu, Kannada, Malayalam, Sinhala, Myanmar or Khmer. So are two more: a zero width joiner
  after a virama on a Malayalam letter, at the end of a word (the old encoding of a chillu), and a
  zero width non-joiner after an Arabic letter and its harakat, before another Arabic letter. Anywhere else,
  such as inside a Latin, Greek or Cyrillic word or next to a digit or punctuation, it is marked, so
  a key with a non-joiner inside it does not look like `requires_approval`.
- Inside a YAML key (with `language="yaml"`), every zero width joiner and non-joiner is marked,
  whatever its script: a key is an identifier, and a joiner in it makes another key that draws the
  same. So is a joiner in an explicit key (after `?`: on its line, or on the lines after it up to its `:`,
  a block-scalar key too), an anchor (`&name`) or an alias (`*name`),
  as an alias with a joiner points at another anchor than the one it draws like.
- The `label`, `oldLabel` and `newLabel` props and marker messages are drawn with markers too, at
  most 20 in each (a message's from the messages' pool), then plain text.

## Diff

`DiffView` (from `@dashworthy/ui-react/diff`) compares two versions of a text, such as two
versions of a flow before you publish one.

```tsx
import { DiffView } from '@dashworthy/ui-react/diff';

<DiffView oldText={v6} newText={v7} oldLabel="v6" newLabel="v7" label="review-and-ship.yaml" language="yaml" />;
```

- It shows the change one column (`unified`, the default) or `split` side by side, with a toggle.
  Set the first layout with `defaultMode`, or hold it yourself with `mode` and `onModeChange`.
  Narrower than `SPLIT_MIN_WIDTH` (720 pixels), the view shows one column. Side by side, each side
  takes half the width, and a long line wraps inside its own side.
- Added and removed lines show a + or −, and the changed words in a changed line are marked. A
  screen reader hears "added" or "removed" for each changed line.
- Unchanged runs fold to a "Show N unchanged lines" button, with `context` lines (default 3)
  kept next to each change.
- It draws the first 5,000 rows after folding. When there are more, a note above says how many are
  drawn and how many changed lines are not drawn yet, and a "Show 5,000 more lines" button after
  them (side by side, "Show 5,000 more rows", as a row there can hold two lines) draws more and
  moves focus to the first new row.
- In one column, a line wider than the view ends in the same right-edge cue as in `CodeView`. Side
  by side, a long line wraps inside its own side, so it never runs past the edge.
- The header counts the lines added and removed (+N −M). Identical texts show "No changes".
- CRLF, LF and a lone CR (as YAML reads it) compare as the same line break. When the endings
  differ, the view says so, and when both sides mix their endings, it says how many lines end
  differently. A last line without a newline is a changed line, with a "No newline at end of file"
  note. A lone CR is marked where it ends a line: side by side, only on the side whose line it
  ends; in one column, once.
- `language="yaml"` colours both sides, with the same tokenizer as `CodeView`. A removed line is
  coloured as the old version reads it; an unchanged or added line as the new version reads it.
- Opening a fold moves focus to the first line it shows, once: a later change of layout, width or
  `context` leaves focus where it is.
- `labels` sets the words the view writes, for an app in another language; each one left out stays
  English. `DiffViewLabels` lists them with their English, such as `unified`, `split` and `layout`
  for the toggle. A word with a number is a function of it, such as `showUnchanged(count)`,
  `showMore(count, unit)` and `pastEdge(line, columns)`; one with a side's label gets the label as
  the view draws it, hidden characters as markers, to place in the node it returns, as
  `name(oldLabel, newLabel, label)`, `sides(oldLabel, newLabel)` (the header's `v6 → v7`, whose
  arrow a right-to-left page may turn) and `lineColumn(side)` do (`lineColumn: (side) => <>Ligne de
  {side}</>`, not a string). `hiddenCharacters(warning)` words the warning above a text with hidden
  characters, such as French text with narrow no-break spaces. `warning` (`HiddenCharactersWarning`)
  holds `example`, the first marker as drawn (`⟨U+202F⟩`); `drawnAsText`, how many runs past the
  budgets are drawn as plain text, 0 for none; `sample`, one of those, or undefined; and the budgets,
  `perView` (2,000 markers in the lines) and `perLabel` (20 in a label). What it gives replaces the
  English. When it gives `null`, the warning is not drawn, and the characters are still marked;
  when it gives `undefined`, as from a branch it missed, the English warning is drawn. The markers
  themselves (`⟨U+202F⟩`, their titles and what a screen reader hears for them), which `CodeView`
  draws too, stay English.

`diffLines(oldText, newText)` is the diff the view draws, for use without it. It uses Myers'
algorithm on lines in linear space; `diffWords` does the same on words inside a changed line, and
`markChangedWords(lines)` marks the words of every changed pair in a diff, as the view does.

Each has a limit on its cost, so a huge rewrite can't stall the page, and says when it reached it:

- A line diff searches for the fewest changes for at most 5 million steps, about 50 ms on an idle
  machine (`diffLines(oldText, newText, { maxSteps })` sets another limit; one that is not a whole
  number at or above zero, such as `NaN`, `Infinity` or `2.5`, means the default). Past that, it anchors on
  the lines found exactly once on each side, as patience diff does, searches between them with as
  many steps again, and keeps whichever result keeps more lines. The result is still a correct diff,
  but it may show unchanged lines as removed and added: `diffLines` answers `approximate: true`
  whenever the limit runs out with the texts still differing, and the view shows a note.
- A pair of lines gets word marks only if each line has at most 10,000 characters and 2,000 words,
  the two could share 30% of their text, and their word diff takes at most 20,000 steps. One diff
  spends at most 1 million steps on word marks; after that, the remaining changed lines are marked
  whole. `markChangedWords(lines)` answers `{ marks, approximate }`: `approximate` is true when a
  pair is marked whole for its cost, not for sharing too little, and the view shows a note.

Both views use the theme's `code-*` colours for syntax and line numbers, and `diff-added`,
`diff-removed`, `diff-added-word` and `diff-removed-word` for changes. Each text colour has a
contrast of 4.5:1 or more on each background, in light and dark.

Colour is never the only cue. Changed words are underlined, a highlighted line has a bar in its
gutter (the current line a wider one), and a message has a bar in its severity's colour:
`code-marker-error`, `code-marker-warning` or `code-marker-info`, which also borders a
hidden-character marker. Those bars and the focus rings and outlines (in `foreground`) have a
contrast of 3:1 or more on every code and diff background, in light and dark.

## Markdown

`MarkdownEditor` (from `@dashworthy/ui-react/markdown`) edits markdown that is sent on exactly as
written, such as a coding agent's instructions or a prompt. It is a CodeMirror 6 source editor with
markdown colours, a formatting toolbar, and Write and Preview tabs. `MarkdownPreview` draws saved
markdown read-only, as the Preview tab does. The entry is its own, so an app that does not import it
never loads CodeMirror, react-markdown or mermaid.

```tsx
import { MarkdownEditor, MarkdownPreview } from '@dashworthy/ui-react/markdown';

<Label id="instructions-label">Worker instructions</Label>
<MarkdownEditor
  id="instructions"
  name="instructions"
  value={form.data.instructions}
  onChange={(text) => form.setData('instructions', text)}
  aria-labelledby="instructions-label"
  aria-describedby={form.errors.instructions ? 'instructions-error' : undefined}
  aria-invalid={Boolean(form.errors.instructions)}
  placeholder="Tell the worker what to do"
/>
<InputError id="instructions-error" message={form.errors.instructions} />

<MarkdownPreview markdown={version.instructions} aria-label="Instructions, version 4" />;
```

- **The text is never changed.** `onChange` gets the whole text exactly as typed, and the hidden
  input that `name` adds holds it exactly: CRLF, a lone CR, tabs, trailing spaces and invisible
  characters stay as they are. Lines split on LF alone, so a CR shows as a dot in the editor.
  Enter writes a bare line break (no list marker, no copied indent), and so do Shift+Enter and Cmd+Enter (Ctrl+Enter
  off a Mac), which keep the spaces after the cursor. A paste writes exactly what was copied (a
  pasted address stays an address), and Tab moves the focus on, as in a textarea. Spell check
  underlines words, but autocorrect and autocapitalize are off. A browser that posts a form itself
  (urlencoded or multipart) writes every line break as CRLF, as the HTML standard says; send the
  text as JSON, as Inertia's form helper does, to keep LF.
- **Hidden characters show.** Each character that can hide text or change the order it reads in is
  drawn as a dot (a control picture for a C0 control), named by its code point in its title and for
  a screen reader, such as `U+202E right-to-left override`: the characters the shared rule in
  `src/lib/hidden-characters.ts` marks, which `CodeView` and `DiffView` mark too (see
  [Hidden characters](#hidden-characters)). That is every zero-width character and invisible
  operator (U+200B to U+200F, U+2060 to U+2064, U+FEFF), every bidirectional embedding, override
  and isolate (U+202A to U+202E, U+2066 to U+2069), the tag characters (U+E0000 to U+E007F, each
  named by the character it spells, as `U+E0054 tag “T”`), the variation selectors and the other
  default-ignorable code points, and every C0 and C1 control but tab and line feed. A zero width
  joiner or non-joiner, or an emoji variation selector, is left as it is where it shapes an emoji or
  a word, as the rule leaves it. `CodeView` and `DiffView` add, for code, the spaces other than
  U+0020 (U+00A0, U+1680, U+2000 to U+200A, U+202F, U+205F and U+3000) and the Braille pattern
  blank (U+2800); the editor leaves those as they are, as prose uses them. The text keeps every
  character.
- **Form props.** `value` and `onChange`, or `defaultValue` when the editor holds the text. With
  `value`, the editor shows and posts only `value`: a change goes to `onChange`, and stays only once
  the app passes it back, so an app can refuse or change it (a length cap, say), as with a React
  `<textarea>`. A new `value` replaces the text without calling `onChange`, and keeps the cursor in
  place. `name` adds a hidden input. When the form is reset (`form.reset()` or a reset button), the
  text goes back to `defaultValue`, or empty: an editor that holds the text resets itself and calls
  `onChange`, and one the app holds calls `onChange` with it. `id`, `aria-labelledby`,
  `aria-label`, `aria-describedby` and `aria-required` go on the text box (the element with role
  `textbox`); name it with `aria-labelledby`, as a `<label for>` cannot name a content-editable box.
  `aria-invalid` draws a red border, which stays red with a red ring when focused. `disabled`
  stops editing and focus, and disables the hidden input, so a form does not post it, as with any
  disabled field. `readOnly` stops editing, but the text can be focused, selected and copied, and a
  form posts it. `placeholder` shows while the text is empty. Both tabs work in either state.
- **Height.** The editor grows with its text from `minHeight` (default `8rem`) to `maxHeight`
  (default `24rem`), then scrolls. Each takes a CSS length or a number of pixels. The Preview tab
  takes the same heights.
- **Toolbar.** Heading (`### `), Bold (`**`), Italic (`_`), Bulleted list (`- `), Numbered list
  (`1. `), Inline code, Code block, Link and Diagram. Each runs on every selected range, as one undo
  step, and gives the focus back to the text. A wrap goes round the selection without the spaces at
  its edges, and comes off again when the selection is already wrapped. A line prefix goes on each
  line that holds text, after its indent, and comes off when every line has it; a list button puts
  its marker in place of the other list's. Inline code and a code block take a longer fence when
  the text holds backticks. Link makes `[text](url)` with `url` selected, or `[](address)` from a
  selected web address. Diagram inserts a small mermaid flowchart at the cursor, on lines of its
  own. Cmd+B and Cmd+I on a Mac, and Ctrl+B and Ctrl+I elsewhere, run Bold and Italic. The toolbar
  is an ARIA toolbar that controls the text box: one Tab stop, then the arrow keys, Home and End.
  It shows in the Write tab only, and its buttons are disabled in a disabled or read-only editor.
- **Preview.** GitHub-flavoured markdown (tables, task lists, strikethrough, autolinks,
  footnotes), drawn with react-markdown and remark-gfm. HTML in the markdown is shown as text and
  never run (no rehype-raw). A link to anything but http(s), mailto, irc or xmpp loses its address.
  A link to another page opens in a new tab with `rel="noopener noreferrer"`. A link within the
  preview, such as a footnote's, scrolls to its target in that preview, in the same tab, in a
  shadow root too. Code blocks are coloured by the docs'
  Shiki setup (`HighlightedCode`, the colours of the docs code blocks), which loads only when a
  block is drawn. The Write tab stays mounted, so the text keeps its undo history and selection.
- **Images.** An image with a relative address, which is the page's own site, is shown, lazily
  and with `referrerpolicy="no-referrer"`. An image with an absolute address is shown only when
  its origin is in `imageOrigins` (`MarkdownPreview` and `MarkdownEditor` both take it; default
  none), such as `imageOrigins={['https://cdn.example.com']}`, and that goes for an absolute
  address of the page's own site too: list the app's own origin to show those. The preview reads
  no `window` to decide, so a server-rendered preview draws each image as the browser does. Any
  other image shows its alt text and host, as a link to it, or as text inside a link it is
  already in (such as a CI badge), and is never fetched, so whoever wrote the markdown cannot
  learn who opened it.
- **Diagrams.** A ` ```mermaid ` block is drawn as a diagram, with mermaid's single-file build,
  which is imported the first time a block is drawn: an app whose text never holds one never loads
  it. It is 5.5 MB (1.6 MB gzipped), in a chunk of its own. A diagram that cannot be drawn shows
  why, in its place, with its source, and the rest of the preview draws as before; mermaid's own
  error diagram is never drawn. Diagrams are drawn in mermaid's `neutral` theme, or its `dark`
  theme inside a `.dark` element or a shadow root whose host has the class, and again when that
  changes. Only the preview draws them: the text is never changed.

  Mermaid never runs in the page. While it lays a diagram out it loads what the diagram names (an
  image shape's image, a participant's icon, an image beside KaTeX math, a `url()` in a
  `classDef`), so it lays each one out in a frame of its own, and nothing a diagram's author writes
  makes a request, runs in the page or reaches its form:
  - The frame is a hidden iframe, sandboxed with `allow-scripts` alone, so its origin is opaque: it
    has no cookies, storage or reach into the page, and submits no form and opens no popup.
  - Its Content-Security-Policy, before anything else in it, lets it load nothing: no image,
    font, stylesheet, fetch, frame or worker, and no script but its own two, by a nonce. So an
    image shape cannot be drawn ("The source image cannot be decoded."), and an icon, or math,
    is left out.
  - The page takes the frame's word that it is ready only from that frame, from an opaque origin,
    and then hands it one end of a `MessageChannel`. Each diagram and each answer goes on that
    channel, so no other `message` listener on the page sees mermaid's SVG before it is cleaned.
    The page takes back an answer only in the shape the frame sends, for the diagram it sent, and
    cleans the SVG with DOMPurify before it is shown. It holds no link
    (`click` and `link` lines do nothing), image, foreignObject, form control, frame, script or
    event handler, and no address but a `#fragment` of the diagram. Its CSS keeps `url()`,
    `src()` and `element()` only when they point at a `#fragment`, and never `image-set()`,
    `-webkit-image-set()`, `image()`, `cross-fade()` or `-webkit-cross-fade()`, which list images
    to load.
  - Labels are SVG text (`htmlLabels: false`), so HTML in a label shows as the text it is.
  - A diagram's own `%%{init}%%` directive or front matter cannot change any of this, or its
    `securityLevel: 'strict'`, its limits, or its CSS, theme variables and fonts. Nothing is drawn
    on load (`startOnLoad: false`).

  Diagrams are drawn one at a time, in one frame, which is removed once none is left to draw. One
  that takes more than 10 seconds is given up on, with that reason, and its frame thrown away with
  mermaid's own queue in it, so the next diagram draws in a new frame. One that mermaid could not
  load, or that took too long, is tried again when it is next shown. A srcdoc frame keeps its
  page's Content-Security-Policy as well as its own: on a page whose policy limits `script-src`,
  the frame's two inline scripts are blocked. The first diagram then shows "The diagram frame did
  not start." after 20 seconds, and the diagrams waiting with it show it at once. Showing them
  again, as on the next view, tries the frame once more, with the same 20 seconds for the first.
  `frame-ancestors` does not touch the frame.
- **Shadow roots.** The editor and the preview work inside an open shadow root that holds the
  theme and Tailwind's CSS. CodeMirror mounts its own styles in that root, the toolbar and the tabs
  move focus there with the arrow keys, and every class reads no `--tw-*` variable that only an
  `@property` rule sets. Mermaid lays a diagram out in its frame, at the end of the document's
  body, and the SVG, with the style mermaid scopes to its id, is shown in the root.
- `labels` sets the words the editor and the preview write, for an app in another language; each
  one left out stays English. `MarkdownEditorLabels` and `MarkdownPreviewLabels` list them with
  their English. A toolbar button's word, by its action (`heading`, `bold`, `bulletList`,
  `codeBlock` and so on), is its name and its title; `shortcut(label, key, mac)` builds the title of
  Bold and Italic from that word and the key, `Bold (⌘B)` on a Mac and `Bold (Ctrl+B)` elsewhere.
  `formatting` names the toolbar, `write` and `preview` the tabs, and `nothingToPreview` fills a
  blank preview. `newDiagram` is the mermaid the Diagram button inserts, whose node names are words.
  `specialCharacter(code)` names a character drawn as a dot, as its title and for a screen reader
  (`U+000D carriage return`), and `selectionDeleted` is what a screen reader hears when
  a selection is deleted. `linkAddress` is the placeholder Link writes for the address, selected to
  type over (`url`). The editor gives `markdownPreview` to its Preview tab, as `MarkdownPreview`'s `labels`.
  The preview's `image` and `imageNotLoaded(host)` word an image it does not load, and `footnotes`
  and `backToReference(reference, citation)` word the footnotes' heading and links back, for a
  screen reader. `diagramFailed` heads a diagram that cannot be drawn. Under it, mermaid's own
  reason, such as a parse error, shows as mermaid wrote it, and each reason that is the preview's
  own has a word: `diagramTookTooLong(seconds)`, `frameDidNotStart`, `frameRemoved`,
  `mermaidDidNotStart`, `mermaidHoldsScriptTag` and `mermaidGaveNoReason`. Numbers come as numbers:

  ```tsx
  <MarkdownEditor
    labels={{
      bold: 'Gras',
      preview: 'Aperçu',
      newDiagram: 'flowchart TD\n    A[Début] --> B[Fin]',
      markdownPreview: { diagramFailed: 'Ce diagramme n’a pas pu être dessiné.' },
    }}
  />
  ```

CodeMirror is used through its own packages (`@codemirror/view`, `state`, `commands`, `language`
and `lang-markdown`), with no React wrapper: the editor needs its `root`, its read-only and
editable settings and its text kept in step with the props, which a small effect does, and a
wrapper would bring its own basic setup (line numbers, folding, search) that this editor leaves out.
It takes lang-markdown's GitHub markdown for the colours only, not its `markdown()` setup, whose
list keys, link paste and HTML completion would write what was not typed.

## Run views

The run views draw a run (of a workflow, a pipeline, a crew of agents) from generic data, not any
one app's. `./run-tree`, `./crew`, the `./branch-graph`, `./time-split`, `./lanes`, the `./handoff` relay, the
`./sequence` diagram, the `./timeline` Gantt, the `./run-timeline` feed, the `./inbox` and the `./fleet` are
all built, each its own entry taking the same shapes. A view shows only what its data holds, and shows
answer and steering buttons only when
the app passes their callbacks.

### The shared shape

A run is a tree of `RunNode`s. Each view's entry exports the types it takes, and they are the same
types in every entry, so data built for one view can be passed to another.

| Field | Type | |
| --- | --- | --- |
| `id` | `string` | Unique in the tree. A stage visited twice is two nodes, two ids. If an id repeats, the first node with it, depth first, is drawn, and a later one is left out with what is under it, with a warning in development. |
| `name` | `string` | |
| `status` | `RunStatus` | See below. |
| `caption` | `string?` | A word or two under the name: what the node is (`group`, `command`), or a worker's model. |
| `start`, `end` | `RunMoment?` | An ISO or database string (`2026-12-22T14:03:07+00:00`, `2026-12-22 14:03:07`), epoch milliseconds or a `Date`. A string with no offset is UTC. Any other string, and a number past what a `Date` holds (such as epoch nanoseconds), is no moment. Leave `end` out while the node is live: its time runs to now. |
| `children` | `RunNode[]?` | In order: a group's stages, a parallel stage's branches or items, a branch's commands. |
| `parallel` | `boolean?` | The children run at the same time rather than one after another. |
| `visit`, `attempt` | `number?` | From 1. A badge shows from the second. |
| `activity` | `string?` | One line on what it is doing, or its latest event. |
| `reason` | `string?` | Why it failed or stopped, what it waits on, or what it asks a person. A card with one opens it in a dialog. |
| `handoff` | `RunHandoff?` | The last handoff it was given: `id` (none, or `null`, to tell handoffs apart by `from` and `at`), `from` (the giver's id), `text`, `at`, and the `items` passed on, for `./handoff`. Give each handoff an `id` or its `at`. |
| `cost`, `tokens` | `number?` | Its own work's; a card with children shows its whole branch's. |
| `context` | `{ used, limit }?` | Its context window, in tokens. |
| `tools` | `string[]?` | The tools it used, by name. |
| `steps` | `RunStep[]?` | Its latest steps, oldest first, each a `label`, and an `id`, `at` and `status` if it has them, for `./inbox`, whose cards unfold them. The run tree does not show them. |

Only `id`, `name` and `status` are required. Leave out what your runs do not have: a run with no
costs shows none, not `$0.00`.

| `RunStatus` | Shown as | Colour |
| --- | --- | --- |
| `needs-person` | Needs you | `warning` |
| `failed` | Failed | `destructive` |
| `waiting` | Waiting (on something else: another run, a dependency) | `secondary` |
| `running` | Running | `info` |
| `stopped` | Stopped (cancelled) | `secondary`, dashed |
| `not-started` | Not started | `outline`, dashed |
| `done` | Done | `success` |

The table is in order of urgency, most urgent first; where a view sums up several nodes (such as a
folded branch), the most urgent status shows. Colours are theme.css's status tokens, so they follow
dark mode and your overrides. Each status has its own icon as well, so colour is never the only
sign. A status this library does not know, such as a newer server's, is drawn with a neutral icon
and its own name, cut at 40 characters, and ranks below every status in the table.

`onAnswer(node, 'approve' | 'reject')` answers a node that needs a person, and
`onSteer(node, steer)` steers one, with `{ type: 'stop' }`, `{ type: 'retry' }` or
`{ type: 'message', text }`.

### Buttons

The buttons that answer or steer (Approve, Reject, Stop and Retry) share two guards in every run
view, from `src/lib/runs`:

- **A wait before a pointer's click.** A button can appear, or move, under a pointer aimed at
  something else: the second click of a double click lands on the Stop that a Retry just made, or
  on the Approve of a dialog that the first click opened; a card that unfolds beside a Stop
  pushes it along, and so does the host's page growing above the tree; and a dialog that closes
  leaves whatever stood under it under the pointer. So a pointer's click counts only once the
  button has stood half a second where it is, measured on the screen, and after a dialog in the
  view closes; the second click of a double click on Stop or Retry never counts. A scroll that
  can move the tree (of the page, of what holds the tree, or along it, in a shadow root too)
  does not count as a move. The view measures its buttons only while the pointer is over it, and
  takes where each stands afresh as the pointer comes in, unless the tree came under a mouse
  that had not moved. In a shadow root the guard works as in the page. A key press, or a screen reader's,
  counts at once, but a repeated key does not press the dialog's buttons, and the dialog opens
  with focus on what it says, so a held or doubled Enter on a gate's status answers nothing.
- **One press until the host answers.** After a press, a gate takes no other answer, and Approve
  and Reject say "Approving…" or "Rejecting…"; Retry says "Retrying…". The view holds what was
  sent, not the buttons, so a button drawn again still waits. A gate takes an answer again once
  the host says it was not taken, or it comes to another visit or attempt, or another run comes;
  Retry, once the host says it was not taken, or the card moves on (from failed or stopped to
  live and back), or another run comes. Stop is held only for a moment: it says "Stopping…" for
  3 s, then takes a press again, as a second Stop does no harm and a Stop that cannot be sent
  does.
- **The host's message.** `answerError` and `steerError` say why a send was not taken. Pass null
  as you send, and the message when the send fails, so the same message again counts:

  ```tsx
  onSteer={(node, steer) => {
    setSteerError(null);
    send(node, steer).catch((error) => setSteerError(error.message));
  }}
  ```

  One message is taken to be for the last send: with several sends waiting, it shows on the
  last of them, and frees that one alone. It shows in an alert on that card, or over the view
  when the card is not drawn or nothing was sent in this run, cut to 280 characters. A value
  that is not text, such as an `Error`, is no message.

### Run tree

```tsx
import { RunTree } from '@dashworthy/ui-react/run-tree';

<RunTree run={run} onSelect={(node) => openVisit(node.id)} />;
```

The run is the root card, and its children sit side by side beneath it in order, joined by
connectors, each card over the left of its branch so the run reads from left to right. A card
shows its name, status and time (its whole branch's, first start to last end, when it has
children), ticking each second while anything is live, and what else its node holds. A wide tree
scrolls sideways in its own box.

| Prop | |
| --- | --- |
| `run` | The root `RunNode`. |
| `onSelect` | Called with a node when its card is clicked, or on Enter or Space. Without it, cards are not selectable. |
| `selectedId` | The selected node's id, when the app holds the selection (`null` for none). It is marked with or without `onSelect`. |
| `onAnswer` | Shows Approve and Reject in a needs-person card's dialog. A gate takes one answer until the host moves it on or says it was not taken (see [Buttons](#buttons)). |
| `answerError` | The host's message on why the last answer was not taken: null as you send, the message when it fails. It is for the gate answered last, and lets that gate take an answer again. |
| `onSteer` | Shows Stop on a live card and Retry on a failed or stopped one, and Retry in a failed card's dialog. Retry takes one press until the host moves the card on or says it was not taken; Stop says "Stopping…" for 3 s after a press. |
| `steerError` | The host's message on why the last Stop or Retry was not taken: null as you send, the message when it fails. It is for the card steered last, and lets its Retry take a press again. |
| `now` | The app's clock, such as its server's time. Without it, the viewer's clock. See server rendering below. |
| `defaultFolded` | Ids of the nodes whose branches start folded. |
| `timeZone` | The zone the start and end in a time's tooltip are shown in; pass the adapter's `timezone`. A moment with no offset is read as UTC whatever it is. A tooltip dates its start and end when they fall on different days there. |
| `formatCost` | How a cost is written; US dollars by default. |
| `label` | The tree's accessible name; the run's name by default. |

- **Summary.** A bar over the tree counts the run's steps (the nodes under the root) and those
  running, needing a person and failed, each status counted once per branch: a parallel stage that
  failed because a branch's command failed is one failure. A screen reader hears a count change;
  the run's cost and tokens, at the bar's end, change too often to be read out.
- **Folding.** A card with children has a fold button that counts what it holds. Folded, the
  button takes the colour and the icon of the most urgent status it hides. The tree decides what
  is folded as it draws, so a run that grows deep or wide in an update is folded in that same
  frame, never drawn open first. A branch starts folded when `defaultFolded` names it, or when its
  children would take the tree past 2,000 cards, counted breadth first. A person can open any of
  them: a branch they open draws all its children, and the 2,000-card budget starts again under
  them. A card 64 levels under the card the tree is drawn from is always folded, and does not open
  in place. Its button says how many more are nested and offers "Open from here", which draws the
  tree from that card, under a row with "Back to the top", how many levels lie between, and the
  three levels just above it. So the tree never draws more than 64 levels: React commits nested
  elements by recursion, so a chain drawn open overflows the stack a few hundred levels down
  (past about 500 in Chromium).
- **Reasons.** A card's status opens its reason in a dialog when it has one: why it failed or
  stopped, what it waits on, or what it asks a person. A failed or needs-person card opens it even
  without one when the app can retry or answer it. Approve, Reject and Retry show there only with
  their callbacks.
- **Handoffs.** When a node is given a new handoff, the connectors from its giver to it light up
  for a moment, and a screen reader hears who handed what to whom: the first three that arrive
  together, each cut to 200 characters, and how many more. Handoffs already there when the tree
  first draws do not light, nor do those in the data that fills a run drawn empty (a root with no
  children, as while it loads), at first or after a switch to another run. A handoff with no `id`
  is told apart by its giver, its receiver and `at`, never by its text, so a text that grows as
  the giver writes it updates the card without lighting it or reading it out again. One update
  lights at most 100 handoffs, the most recent by `at`. A handoff whose giver is more than 64
  steps away along the tree lights only the two cards.
- **Text from the data.** Names, captions, activities, handoffs, tools and reasons are each
  isolated (`dir="auto"` with `unicode-bidi: isolate`), so a right-to-left override in one does
  not reorder the words after it. The bidirectional controls and marks are left out of tooltips
  and labels. A tooltip that joins a name with the tree's own words also sets the name apart, with
  U+2068 and U+2069, so a right-to-left name does not move a count or a colon. A name, caption,
  activity, reason, handoff text or tool that is not a string is shown as text when it is a
  number, and left out otherwise. A card with no name shows its id. A child that is not an object
  with an id is left out.
- **Server rendering.** A server's clock and zone are not the viewer's. Without `now`, a live card
  draws no running time, and a time's tooltip is written in `timeZone`, or UTC without one, until
  the page has hydrated; then the browser fills them in, on the viewer's clock and in the
  viewer's zone. Pass `now` to draw live times on the server too, but the tree then keeps to that
  clock and does not tick, so pass a moving one.
- **Keyboard.** The tree is one Tab stop, as the WAI-ARIA tree pattern has it: Tab lands on the
  card last focused (at first the selected card, or the run), Tab again reaches that card's own
  buttons and then leaves the tree, and Shift+Tab comes back to the same card. On a card, Down
  and Up move through the cards shown, Right unfolds a branch or goes into it (on a card 64 levels
  down, it opens the branch from there), Left folds it or goes to the parent, Home and End go to
  the first and last card, and Enter or Space selects. The focused card, and a focused fold,
  status, Stop or Retry button, has an outline of its own; the selected card has a primary
  outline on its edge, which the focus outline takes the place of while it has focus. Every
  border and outline has a style of its own, and a dialog opens inside the tree's shadow root
  when it is in one, so the tree draws in a shadow root too. There a reason dialog keeps Tab in
  it and hides the rest of the root from assistive technology, as in the document. A reason dialog
  opens with focus on what it says. Escape closes a dialog and gives focus back to the card's status. When an answer, Stop or Retry
  moves a card on, so the button pressed goes, focus goes back to the card.

### Crew

```tsx
import { RunCrew } from '@dashworthy/ui-react/crew';

<RunCrew run={crew} onSelect={(member) => openWorker(member.id)} />;
```

A crew of workers, such as a lead agent and the agents it hands work to, as a tree of cards: the
lead at the top, the members it leads side by side under it, each over its own, joined by lines.
It takes a `RunNode`, as the run tree does: the lead is the root, and a member's `children` are the
members it leads. A card shows a member's name, its `caption` (a model, a role), a visit or attempt
badge, its status, its `activity` and a bar of its `context`, and, on a tray under it, its `tools`
and the last `handoff` it was given, with who gave it. When a member is given a new handoff, the
lines from the member that gave it light up to its card. Opening a card opens its details, where
the app's answer and steering buttons are. In a box under 42rem wide, each level is indented under
the one above and the cards fill the width, as on a phone: a container query, so a crew in a
narrow panel of a wide page lays out the same way.

| Prop | |
| --- | --- |
| `run` | The crew: the lead, with the members it leads as its `children`, and theirs under them. Null, as JSON while it loads, draws "No members yet." |
| `onSelect` | Called with a member when its card is opened, by a click, Enter or Space. Without it, cards are not selectable; they still open their details. |
| `selectedId` | The selected member's id, when the app holds the selection (`null` for none). It is marked with or without `onSelect`. |
| `onAnswer` | Shows Approve and Reject in the details of a member that needs a person. A gate takes one answer until the host moves it on, it asks another question, or the host says it was not taken (see [Buttons](#buttons)). |
| `answerError` | The host's message on why the last answer was not taken: null as you send, the message when it fails. It is for the gate answered last, and lets that gate take an answer again. |
| `onSteer` | Shows Stop in a live member's details, Retry in a failed or stopped one's, and Message in any member's, called with `{ type: 'stop' }`, `{ type: 'retry' }` or `{ type: 'message', text }`. |
| `steerError` | The host's message on why the last Stop, Retry or message was not taken. It is for the member steered last, lets its Retry take a press again, and puts a message back in the field. |
| `now` | The app's clock, such as its server's time, for a member's time in its details. Without it, the viewer's clock. |
| `timeZone` | The zone the times in a member's details are written in; pass the adapter's `timezone`. A moment with no offset is read as UTC whatever it is. |
| `formatCost` | How a cost is written in a member's details and the bar over the crew; US dollars by default. |
| `label` | The crew's accessible name; the lead's name by default. |

- **Cards.** Each line of a card keeps its height whether its value is there or not, so the cards
  of a row stand alike, and an activity, context or handoff that comes, grows or goes never moves
  a card or a line. A tray names three tools and counts the rest. The context bar shows the share
  used, in the info colour, then amber from 80% and red from 95%, with its tokens (`41k/200k`); a
  context whose `used` and `limit` are not finite numbers, `used` 0 or more and `limit` over 0, is
  left out. A card shows no time, cost or tokens: its details do, so nothing on a card ticks.
- **Details.** Opening a card opens a dialog with the member's status, its time (from its start to
  its end, or to now while it is live), its reason (why it failed or stopped, what it asks, what it
  waits on), its activity, its context in tokens and as a share, its cost and tokens (and, for a
  member that leads others, theirs with it), every tool by name (the first 50, then a count), and
  its last handoff, with who gave it and when. The dialog opens with focus on what it says, so a
  held key presses nothing; Escape closes it and gives focus back to the card. In a shadow root it
  opens inside that root and works as it does in the document: Tab stays in the dialog, and the
  rest of the root, but for the crew's live region, is hidden from assistive technology while it is
  open.
- **Answers and steering.** Approve and Reject show for a member that needs a person, with
  `onAnswer`; Stop while a member is live, Retry once it has failed or stopped, and Message at any
  time, with `onSteer`. Message opens a field for a short instruction: Enter or Send sends it,
  trimmed, and never empty, and a held Enter sends it once; Escape closes the field first, then the
  details. A send closes the details, gives focus back to the card, and tells a screen reader what
  was sent ("Message sent to Compare."). The buttons, Send among them, take the run views' guards
  (see [Buttons](#buttons)). A Stop and a message are not held, so each press sends; Retry and an
  answer are held until the host says they were not taken, the member moves on, or another run
  comes. A member answered that runs and asks again, or asks another question, takes an answer
  again. The host's message shows under the card it was for (over the crew when that card is not
  drawn, or nothing was sent in this run), and in its details; a message not taken goes back in the
  field, to send again.
- **Handoffs.** When a member is given a new handoff, the lines from its giver to it light up for a
  moment, through the cards between, and its card shows a ring. Between members of one lead, the
  light runs along their bar and does not climb to the lead. Handoffs already there when the crew
  first draws do not light, nor do those of the first data after a crew drawn empty (a lead with no
  members, as while it loads), nor those of a crew with another lead. A handoff with no `id` is told
  apart by its giver and `at`, never its text. One update lights at most 100 handoffs, the most
  recent by `at`.
- **Summary.** A bar over the crew counts its members, the lead among them, and those running,
  needing a person and failed, each by its own status: in a crew each card is a worker, so a lead
  at work while its members work is one more at work. Then the crew's cost and tokens, when it has
  them.
- **What a screen reader hears.** One polite live region tells what arrived (who handed what to
  whom, the first three, each cut to 200 characters, and how many more), what the person sent, and
  how the counts moved, gathered for a second and told together. The crew's first data, and a crew
  drawn empty that fills, are told nothing of: only what changes after. A lead drawn with no
  members for a while, as the host reloads, is no change, and the same words told twice are heard
  twice.
- **Many members.** At most 2,000 cards are drawn, breadth first from the lead, as the run tree
  draws at most 2,000. A card whose members are not all drawn says how many under it are not. A
  "Show more" button draws the next 2,000, tells a screen reader how many, and takes focus to the
  first of them. At most 64 levels are drawn, as React draws nested elements by recursion; the
  deepest card says how many are nested under it. No card shows a time, so a tick draws none of
  them again, and a focus move draws again only the two cards it changes.
- **Keyboard.** The crew is one Tab stop, as the WAI-ARIA tree pattern has it. On a card, Down
  and Up move through the cards in reading order, Right goes to its first member, Left to the
  member that leads it, Home and End to the lead and the last card, and Enter or Space opens its
  details (once for a key held down). The focused card has an outline of its own, 4px out; a
  selected card has a primary outline on its edge.
- **Colour.** The lines between cards, a lit line at the faintest of its pulse, the context bar's
  fill and edge, the focus and selection outlines and a lit card's ring are 3:1 or more against what
  they are drawn on, in light and dark, and text is 4.5:1 or more, on the tray too. Every border and
  outline has a style of its own, and a card's shadow and lit ring are written out, so the crew
  draws in a shadow root as well.
- **Text from the data.** Names, captions, activities, tools, handoffs and reasons are each
  isolated (`dir="auto"` with `unicode-bidi: isolate`), and the bidirectional controls and marks
  are left out of tooltips, labels and what a screen reader hears; a tooltip sets each part of the
  host's text apart between U+2068 and U+2069. Text that is not a string is drawn as the run tree
  draws it: a number as itself, anything else as none, and a member with no name by its id. A
  member that is not an object with an id, tools that are not a list, and a handoff that is not an
  object are left out.
- **Repeated ids.** Each id keeps its first member, depth first; a later one is left out, with
  those under it. In development, the crew warns once for each set of ids given twice, naming the
  first 20, their controls written as escapes.
- **Server rendering.** No card shows a time, so a crew drawn on a server hydrates in the browser
  as it is; a member's details, which show its time, open only in the browser.

A host whose workers carry no context, tools or handoffs passes none, and those lines stay blank,
each card keeping its height. A host that only watches passes neither `onAnswer` nor `onSteer`,
and a member's details then show what it holds with nothing to press.

### Branch graph

```tsx
import { BranchGraph } from '@dashworthy/ui-react/branch-graph';

<BranchGraph run={run} onSelect={(node) => openVisit(node.id)} />;
```

A run drawn as lanes over time, forking and joining back. It takes the same `RunNode` tree as the
run tree. The run is the top lane. Each child of a parallel stage (`parallel: true`) is a branch,
with a lane of its own: a fork line leaves the parent's lane when the branch starts, inside the
parallel stage's time, and a join line comes back to it when the branch ends. Children that run
one after another stay on their parent's lane. Once a branch has joined back, a later branch can
take its lane again, so the graph is only as tall as the most branches running at once.

- **A step**, a node with no children, is a block from its start to its end, with its status's
  colour, icon and name. A live step grows into now.
- **A fork**, a parallel stage with branches, is a dashed block on its parent's lane. Its branches
  leave from inside it, each when it starts, so a fan-out's queued items leave as each begins.
- **A group**, a node whose children run one after another (the run itself, a group stage, or a
  branch with its commands), is a bracket over its steps. A lane has a row of brackets for each
  level of groups, 3 at most. A group nested deeper is listed for a screen reader but not drawn,
  and its steps are drawn.

| Prop | |
| --- | --- |
| `run` | The run, a `RunNode`. Ids are meant to be unique: the first node of an id, depth first, is drawn, and a later one is left out with what is under it. An id and its number (`5` and `'5'`) are one id. An entry that is not an object with an id is left out, and `children` that is not a list is none. A run with another root id is another run: nothing stays selected, and its forks that joined are history, not news. |
| `onSelect` | Called with a node when it is clicked, or on Enter or Space. Without it, nodes are not selectable. |
| `selectedId` | The selected node's id, when the app holds the selection (`null` for none). It is marked with or without `onSelect`. |
| `now` | The app's clock, such as its server's time. Without it, the viewer's clock, ticking each second while the run is live. See server rendering below. |
| `timeZone` | The zone the axis and each node's start and end are written in; pass the adapter's `timezone`. A moment with no offset is read as UTC whatever it is. |
| `label` | The graph's accessible name; `Branches` by default. |
| `className` | A class for the root. |

- **Time.** The graph shows the whole run, from its first start to its last end, or to now while
  anything in it is live (366 days at most, as in `./lanes`). The axis is the lanes' axis: a round
  step that fits, with a tick for each 64 px. While the run is live, a now line is drawn at the
  right edge. There is no playback and no zoom: the graph shows the run as it is now.
- **Lanes.** A branch takes the first lane below its parent's on which everything ended a
  fiftieth of the run's time before the branch starts, so two branches never seem to be one, and
  holds it to its end. A live branch keeps its lane to now. A branch that has not started takes no
  lane and is listed for a screen reader. A fork inside a branch takes lanes below that branch.
- **Words.** Each track is a list with a name: the run's name, or a branch's name and its place,
  as in "Links, branch 2 of 3 of Verify". Each item says in words what it is (a fork and how many
  branches, a group and how many steps), its status, its times, its visit and attempt, its
  activity, which branch it is and when it joined back, and what it asks, waits on, or why it
  failed or stopped. A step that has not started is listed but not drawn.
- **Summary.** A bar over the graph counts the forks and branches, and what is running, needs a
  person and failed, as the run model counts them (a fork failed because a branch failed is one
  failure). A screen reader hears a count change, but not a live step's time as it ticks.
- **News.** When all the branches of a fork are back, a screen reader hears it, as in "Verify:
  3 branches back, 2 done and 1 failed." It also hears when the run ends. News within a second is
  told together: the first three, each cut to 200 characters, and how many more. The first data of
  a run is not news. Nor is the first data after a run that had nothing started (while it loads),
  or another run's data.
- **Selection.** The selected item has an outline of its own. The lines of its branch are drawn
  strong, and so are the lines of the focused item's branch while focus is in the graph.
- **Keyboard.** The graph is one Tab stop, on its first step. Each lane's bracket rows and its
  steps' row are rows. Left and Right move along a row, and Home and End go to its first and last
  item. Up and Down go to the item in the row above or below that shares the most time, or else
  the one whose middle is nearest. Enter or Space selects. Space never scrolls the page from an
  item.
- **Many items.** At most 2,000 items are drawn, the latest first, as the run tree draws at most
  2,000 cards. "Show N more items" draws the next 2,000 back in time, tells a screen reader how many
  it added (and how many of them have not started), and takes focus to the first of them drawn, or
  keeps it on the graph when none can be drawn, as when they have not started. A tick draws again only what is live: its items,
  and the lines that grow into now. The rest are placed by time through CSS variables, so only
  the window's variables change.
- **Phones and narrow boxes.** The graph keeps a width of 36rem and scrolls sideways in its own
  box, which opens at its latest time. The page itself does not scroll sideways.
- **Colour.** The lines of the tracks, forks and joins, the now line, the grid, the lanes' edges,
  each step's end, a fork's dashed edge, each bracket and a live step's growing edge are 3:1 or
  more against what they are drawn on, in light and dark. Text is 4.5:1 or more. Every border has
  a style of its own, and the selection, a block's shadow and the lines' shifts are written with
  values of their own, so they draw in a shadow root as well
  (`src/components/runs/branch-graph-css.test.ts`).
- **Text from the data.** Names, activities and reasons are isolated (`dir="auto"` with
  `unicode-bidi: isolate`), as the other run views have them. The bidirectional controls and marks
  are left out of list names and of what a screen reader hears. An item's tooltip sets each part of
  the host's text apart between U+2068 and U+2069. A number is drawn as itself, anything else that
  is not text as none, and a node with no name by its id.
- **Repeated ids.** In development, the graph warns once for each set of ids given twice. It names
  the first 20, with their controls written as escapes.
- **Server rendering.** Without `now`, a live step is drawn as a mark at its start, with no running
  length and no now line. Without `timeZone`, times are written in UTC until the page has hydrated.
  Then the browser fills them in, on the viewer's clock and in the viewer's zone.
- **Motion.** Nothing pulses on a loop. A live step shows that it is live by growing into now, a
  step each second, by the now line and by its status. A running step's icon spins only where the
  person has not asked for reduced motion.

A host can show its runs here as it maps them for the run tree. A parallel stage's visit is a
node with `parallel: true`, and its branches (or a fan-out's items) are its children, each ending
when its branch ended. A branch's commands are the branch's children, and a loop-back's second
visit of a stage is a node of its own, with `visit: 2`. A gate waiting on a person is
`needs-person`, with its question as the `reason`. The graph takes no answer and no steering: the
run tree and the lanes answer gates.

### Time split

```tsx
import { TimeSplit } from '@dashworthy/ui-react/time-split';

<TimeSplit slices={slices} />;
```

Where a run's time went: its whole time, a strip of ticks in proportion with each part's ticks
together, and a legend of each part's name, time and share. The shares and the ticks are split by
largest remainder over the parts' true shares, so a larger part never shows less than a smaller
one. There is no minimum: a part under 0.5% reads `<1%` and draws no tick, but keeps its row, and
no larger part is shrunk to give it one. The whole per cents sum to 100%, unless the parts under
0.5% hold half a per cent or more together. Pointing at a part's legend row, or at its ticks,
lights its ticks and dims the rest.

A slice is a share of the run's time, counted once however many branches overlapped in it:

| Field | Type | |
| --- | --- | --- |
| `id` | `string` | Unique in the split. If an id repeats, the first slice with it is drawn and the later ones are left out. |
| `name` | `string` | What the legend calls it: `Needs you`, `Working`, or a part of your own. A number is written out; a name with no text (missing, null, anything else, or only bidirectional marks) gives way to the id. |
| `ms` | `number` | The time counted so far, in milliseconds; up to `growingSince` for a part still growing. A negative or unreadable time counts as none, and one past 8.64e15 (as far as a `Date` reaches) as that. |
| `kind` | `TimeSliceKind?` | What it was spent on, which colours it and orders it. A kind this library does not know is drawn as no kind. |
| `growingSince` | `RunMoment?` | For a part still growing, such as a person's turn not yet taken: the split adds the time from then to now, each second. A moment as the shared shape reads one: a date alone is no moment, and the part does not grow. |

| `TimeSliceKind` | Spent on | Colour |
| --- | --- | --- |
| `needs-person` | A person's turn: a gate or an approval waiting | `warning-line`, the amber of `needs-person` for a mark on the page |
| `waiting-on-run` | A wait on another run, or a dependency | `muted-foreground`, as `waiting` |
| `commands` | Commands running | `chart-4` |
| `working` | The rest of the work | `info-line`, the blue of `running` for a mark on the page |

The table is the split's order, and the order of precedence an app counts by: where branches
overlap, a moment in a person's turn counts as theirs, then as a wait, then as commands, then as
work. Parts with no kind, or a kind this library does not know, follow in the order you give them,
all in one neutral colour (`foreground`) that is no kind's: the legend's order and the pointer
tell them apart. Every tick colour stands 3:1 or more against the page in both themes.

| Prop | |
| --- | --- |
| `slices` | The parts, as above. |
| `now` | The app's clock, such as its server's time. Without it, the viewer's clock, ticking each second while a part grows. See server rendering below. |
| `ticks` | How many ticks the strip has: 60 by default, and for a number below 1 or one it cannot read, and at most 100. |
| `label` | The split's accessible name; `Where the time went` by default. |

- **Live.** While a part grows, the split says `live`, and its times and shares move each
  second. Nothing in it is a live region, so a screen reader is not told every tick.
- **No time.** A split whose parts hold no time shows them at `0s`, with a dash for the share and
  an empty strip; a split with no parts says `No time yet.`
- **The strip.** Its ticks shrink to fit its box, down to 2 px with 1 px between them, so 100 ticks
  fit in 299 px, a 320 px screen. Empty ticks, for no time or for the room the parts too short for
  a tick hold together, are short marks in the muted colour, 3:1 or more against the page, so they
  read as empty, not as a wait.
- **Many parts.** The legend lists the 50 largest parts, in the split's order, and sums the rest
  into one last row, `N more parts`, with its own time, share and ticks in the neutral colour. So a
  run of very many parts draws at most 51 rows, each second it grows.
- **Screen readers.** The strip is hidden from them, as the legend, a list named after the
  split, says all it shows.
- **Text from the data.** A part's name is isolated (`dir="auto"` with `unicode-bidi: isolate`),
  so a right-to-left override in one does not reorder the words after it, and the bidirectional
  controls are left out of its tooltip.
- **Server rendering.** A server's clock is not the viewer's. Without `now`, a growing part shows
  the time counted so far until the page has hydrated; then it grows on the viewer's clock. Pass
  `now` to grow it on the server too.

### Sequence

```tsx
import { SequenceDiagram } from '@dashworthy/ui-react/sequence';

<SequenceDiagram sequence={sequence} label="Release notes for 4.2" />;
```

A sequence diagram: a column for each participant, with its lifeline, and a row for each message
between them, in time order. A call is a solid arrow and a reply a dashed one; a failed message is
crossed where it would have arrived, and one waiting on a person is amber. A frame boxes the
messages sent in parallel (`par`), repeated (`loop`) or tried again (`retry`). Each row gives its
time into the sequence, with the time of day on hover; a live message shows how long it has gone
on, ticking each second, and its status, and any message shows its `detail`. A wide diagram
scrolls sideways in its own box, each column at least 10rem.

It takes a `RunSequence`: `participants` and `messages`.

| `SequenceParticipant` | |
| --- | --- |
| `id`, `name` | |
| `kind` | `person`, `worker` (a stage, an agent), `tool` (a command) or `external` (another run). Each has its own icon. A kind this library does not know is drawn with a neutral icon and its own name. |
| `caption` | A word or two under the name. |
| `description` | Given on hover and to a screen reader. |

| `SequenceMessage` | |
| --- | --- |
| `id`, `label` | Ids are meant to be unique; of two messages with one id (a number and its string being one), the first is drawn, and a development build warns of the ids given twice, as the run tree does. A message with no label says none. |
| `from`, `to` | Participants' ids; the same id twice for a message a participant sends itself, drawn as a loop. |
| `kind` | `call` (the default) or `reply`. |
| `replyTo` | The call a reply answers: a screen reader hears how long after its call it came. |
| `at` | When it was sent. Rows are drawn in this order; one with no `at` stays after the message before it. |
| `status` | `done` by default. `failed` is crossed, `needs-person` amber, and a live status ticks. |
| `frames` | The frames round it, outermost first: `{ id, kind: 'parallel' \| 'loop' \| 'retry', label? }`. Adjacent messages that share a frame's `id` are boxed together. A message is drawn in its first 8, with a "+N frames" tag for the rest. |
| `detail` | One line more: a command's output, a transition's reason. |

| Prop | |
| --- | --- |
| `sequence` | The `RunSequence`. |
| `onSelect` | Called with a message when its row is clicked, or on Enter or Space on its select button. Without it, rows are not selectable. |
| `selectedId` | The selected message's id, when the app holds the selection (`null` for none). Marked with or without `onSelect`. |
| `id` | The run's id. Another id is another run: the buttons wait half a second again, and nothing sent is still waited on. |
| `onAnswer` | Shows Approve and Reject on a message waiting on a person. A message takes one answer until the host moves it on or says it was not taken (see [Buttons](#buttons)). |
| `answerError` | The host's message on why the last answer was not taken, shown on that message, or over the diagram when it is not drawn. Set, or changed, after a press, it lets that message take an answer again. |
| `onSteer` | Shows Stop on a live message, and Retry on a failed or stopped one, the run tree's own. Each takes one press until the host moves the message on or says it was not taken. |
| `steerError` | The host's message on why the last Stop or Retry was not taken, shown as `answerError` is. Set, or changed, after a press, it lets Stop and Retry take a press again. |
| `now` | The app's clock, such as its server's time. Without it, the viewer's clock. See server rendering below. |
| `timeZone` | The zone the time of day on hover is given in; pass the adapter's `timezone`. A moment with no offset is read as UTC whatever it is. |
| `label` | The diagram's accessible name; `Sequence` by default. |

- **Participants left out.** A message that names an id no participant has still gets its two
  ends, in one dashed Unknown column at the end that every such id shares; its words name each id.
- **Size.** What the diagram draws grows with what it shows, not with what the host sends: the
  lifelines are one layer behind the rows, the columns stop at 24 (the rest fold into one dashed
  "N more" column), the rows at 2,000 with a "Show 2,000 more" button, and a message draws at most
  8 frames. Frames that cross without nesting each take a depth of their own, the eighth at most.
  A tick of the viewer's clock draws only the live rows again.
- **Screen readers.** The rows are an ordered list of the messages in words, such as "Verify to
  check-links, call: npm run links. 2:07:51 PM, 6m 38s in. Failed: exit code 1. In parallel: Verify
  branches." The arrows, lifelines and frames are hidden from it. A legend under the diagram keys
  the lines for a sighted reader.
- **Statuses and kinds it does not know.** A message's status this library does not know is drawn
  plainly, as the run tree draws one, with a muted line; a frame's kind it does not know is named
  by its own name, cut at 40 characters.
- **Text from the data.** Participants' names, captions and descriptions, messages' labels and
  details and frames' labels are each isolated (`dir="auto"` with `unicode-bidi: isolate`), so a
  right-to-left override in one does not reorder the words after it, and the bidirectional controls
  and marks are left out of tooltips, labels and what a screen reader hears. A tooltip that joins
  the host's text with the diagram's own words sets each part of the host's apart (U+2068 …
  U+2069), as the run tree's do; accessible names do not. Text that is not a string is drawn as the
  run tree draws it: a number as text, anything else as none, and a participant with no name by its
  id. A participant, message or frame that is not an object with an id is left out, and a list that
  is not an array is read as empty.
- **Buttons.** Stop, Retry, Approve and Reject are guarded as the run tree's are (see
  [Buttons](#buttons)): a pointer's click counts only once a button has stood half a second where it
  is (since it appeared, its row moved, or the diagram's layout moved it), a key press at once, and
  a message takes one answer and one steer until the host says it was not taken, the message moves
  on, or another run comes.
- **Server rendering.** A server's clock and zone are not the viewer's. Without `now`, a live
  message shows no length, and without `timeZone` the times of day are written in UTC, until the
  page has hydrated; then the browser fills them in, on the viewer's clock and in the viewer's zone.
- **Keyboard.** Without `onSelect`, Tab reaches the diagram, and the arrow keys scroll it. With
  `onSelect`, each row has a select button, named by the row's words and `aria-current` when
  selected, beside the row's own buttons. The select buttons are one Tab stop: Down and Up move
  through the rows, Home and End go to the first and last, Enter or Space selects, and Tab goes on
  to the rows' buttons. When an answer or a steer moves a message on and its button goes, focus goes
  back to the row. A focused row, or the diagram, has an outline of its own, inside the row, apart
  from the selected row's solid outline of `--primary` outside it.
- **Colour.** Every line, arrowhead, cross and frame stands 3:1 or more against the background, and
  every text 4.5:1, in both themes. A running message's line is drawn in `--info-line`, and pulses
  no fainter than 3:1; a failed one in `--destructive-foreground`; one waiting on a person in
  `--warning-line`, the warning colour for a mark on the background (the time split's too); and one
  stopped or not started with a thin muted line, not by fading it.
- **Shadow roots.** Every border the diagram draws has a style of its own, and the selection, the
  heads' shadow and the arrowheads set their own outline, box-shadow and translate, so it draws the
  same in a shadow root, which sets none of Tailwind's `--tw-*` variables.

To map a run: a transition is a call from one stage to the next, labelled with its route; a
command run is a call to its command, answered by a reply with its result; a gate is a
`needs-person` call to the person, answered once they answer; a wait on another run is a
`waiting` call to that run; a parallel stage's messages share a `parallel` frame, and a loop back's
visits a `loop` frame.

### Mapping your runs

Build the tree from what your app records. A stage visit is a node, from when it was entered to
when it was left; a parallel stage holds its branches; a gate waiting on a person is
`needs-person`, with its question as the `reason`, until it is answered:

```ts
import type { RunNode } from '@dashworthy/ui-react/run-tree';

const run: RunNode = {
  id: 'run-81',
  name: 'Release notes for 4.2',
  status: 'needs-person',
  start: '2026-12-22T14:00:00Z',
  children: [
    // A stage visit, with the handoff the stage before it gave, and when.
    { id: 'edit/1', name: 'Edit', caption: 'stage', status: 'done', visit: 1,
      start: '2026-12-22T14:00:00Z', end: '2026-12-22T14:02:10Z',
      handoff: { from: 'draft/1', at: '2026-12-22T14:00:00Z', text: 'A first draft, ready to edit' } },
    // A parallel stage: its branches are its children, run at the same time.
    { id: 'verify/1', name: 'Verify', caption: 'parallel', status: 'failed', parallel: true,
      start: '2026-12-22T14:02:10Z', end: '2026-12-22T14:03:34Z',
      children: [
        { id: 'verify/1/spelling', name: 'Spelling', status: 'done',
          start: '2026-12-22T14:02:10Z', end: '2026-12-22T14:02:38Z' },
        { id: 'verify/1/links', name: 'Links', status: 'failed', reason: '3 links answered 404.',
          start: '2026-12-22T14:02:10Z', end: '2026-12-22T14:03:34Z' },
      ] },
    // A gate waiting on a person: no end yet, so its time runs to now.
    { id: 'sign-off/1', name: 'Sign-off', caption: 'gate', status: 'needs-person',
      start: '2026-12-22T14:03:40Z', reason: 'Publish the release notes for 4.2?' },
  ],
};
```

A dependency wait on another run is `waiting`, a branch cancelled because another failed is
`stopped`, and a loop-back's second visit of a stage is a new node with `visit: 2`. Give each
handoff an `id` or its `at`: the tree tells handoffs apart by those, never by their text. Leave out
`cost`, `tokens` and `context` if your runs do not record them. Map again whenever the run
changes and pass the new tree; the tree keeps what is folded and selected by id. A run with
another root id is another run: it starts with its own `defaultFolded`, nothing selected, and the
Tab stop on its root.

For `./time-split`, walk the run from its start to its end, or to now, and count each moment
once, in the first kind it falls in: a gate waiting, then a dependency wait, then a command
running, then work. A part still growing, such as a gate waiting now, takes the time counted up
to the moment it began growing as `ms`, and that moment as `growingSince`:

```ts
import type { TimeSlice } from '@dashworthy/ui-react/time-split';

const slices: TimeSlice[] = [
  // The sign-off gate has waited since 14:03:40; the split grows it into now.
  { id: 'needs-person', name: 'Needs you', kind: 'needs-person', ms: 0,
    growingSince: '2026-12-22T14:03:40Z' },
  { id: 'commands', name: 'Running commands', kind: 'commands', ms: 84_000 },
  { id: 'working', name: 'Working', kind: 'working', ms: 136_000 },
];
```

### Lanes

```tsx
import { RunLanes } from '@dashworthy/ui-react/lanes';

<RunLanes lanes={lanes} windowMs={30 * 60 * 1000} onSelect={(block) => openVisit(block.id)} />;
```

A live timeline of work, one lane per worker (or one per run). Each lane is a `RunLane`, with an
`id`, a `name`, an optional `caption` and its `blocks`, each a `RunPart` placed by its `start` and
`end`. A live block has no end yet, so it grows into now, and the window moves on with the clock
while anything is live. A block's `handoff.from` names the block, in any lane, that handed it work;
a line is drawn from that block, at the handoff's `at` within its time (or at its end, or the
receiver's start if that is earlier, without one), to the start of this one, between lanes or
along one. A giver still live, such as a lead that keeps running while it hands work on, hands it
on at that moment, not at now.

| Prop | |
| --- | --- |
| `lanes` | The `RunLane`s, top to bottom. Ids are meant to be unique: the first lane of an id, and the first block of an id across every lane, are drawn, and a later one is left out. An entry that is not an object with an id is left out, and `blocks` that is not a list is none. |
| `id` | The run, or set of runs, the lanes show. Lanes with another `id` are drawn afresh: their handoffs are history, not news, and nothing stays selected. |
| `windowMs` | How much time shows, ending at now while anything is live and at the last end otherwise, held to a second at least and 366 days at most. Without it, all of the lanes' time shows, 366 days of it at most. |
| `onSelect` | Called with a block and its lane when it is clicked, or on Enter or Space. Without it, blocks are not selectable. |
| `selectedId` | The selected block's id, when the app holds the selection (`null` for none). It is marked with or without `onSelect`. |
| `onAnswer` | Shows Approve and Reject in a waiting block's decision, called with the block, the answer and its lane. A gate takes one answer: see Decisions below. |
| `answerError` | Why the last answer sent was not taken: the host's message, shown under the decision it was for, or over the lanes when nothing was sent. A value set or changed after a press lets that gate take an answer again. |
| `now` | The app's clock, such as its server's time. Without it, the viewer's clock. See server rendering below. |
| `timeZone` | The zone the axis and a block's start and end are written in; pass the adapter's `timezone`. A moment with no offset is read as UTC whatever it is. A block dates its start and end when they fall on different days there. |
| `label` | The lanes' accessible name; `Lanes` by default. |

- **The window.** It ends at now while anything is live, and a minute past now at most, as a
  viewer's clock may lag the server's; a moment past what a `Date` holds is no moment. A block that
  began before the window is drawn from its edge with a mark (‹), and says when it began; one
  wholly outside it is not drawn, but stays in its lane's list for a screen reader, which hears
  that it fell before the time shown. The axis takes a round step that fits the window, from a
  second to a week, then calendar months and years, with a tick for each 64 px of its width and 24
  at most; its hours fall on the hour, its days at midnight and its months on the first, in
  `timeZone`. It labels the right edge Now while anything is live.
- **Decisions.** A block that needs a person carries its decision under it: what it asks (its
  `reason`), with the run views' Approve and Reject only when the app passes `onAnswer`. A pointer's
  click counts only once the buttons have stood half a second where they are: after the decision
  appears, moves up in its lane, or moves under the pointer. A key press counts at once, but not a
  key held down past its repeat. Once one is
  pressed, focus goes back to the block, and both say "Approving…" or "Rejecting…" and take no
  other until the app passes a new `answerError`, the gate moves on (its status changes, or it comes
  to another visit or attempt), or another run comes.
- **Handoffs.** When a block is given a new handoff, its line lights up and the block shows an
  inset ring for a moment, and a screen reader hears who handed what to whom: the first three that
  arrive together, each cut to 200 characters, and how many more. Arrivals within a second are
  told together. A handoff is told apart by its giver and moment, not its words, so one whose text
  grows is not news again. Handoffs already there when the lanes first draw do not light, nor do
  those of the first data after lanes drawn empty (while loading), nor those of lanes with another
  `id`. Every block also says in words who handed it work, and from which lane.
- **Summary.** A bar over the lanes counts them and the blocks running, needing a person and
  failed; a screen reader hears a count change, but not a live block's time as it ticks.
- **Many lanes and blocks.** At most 2,000 lanes and blocks are drawn together, the latest blocks
  first, each with its lane, then the lanes with none drawn, as the run tree draws at most 2,000
  cards. A "Show more" button draws the next 2,000 back in time, tells a screen reader how many it
  added, and takes focus to the first block of them drawn. A tick draws again only what moves: the
  lanes with a live block, and their live blocks. The rest are placed by time through CSS
  variables, so only the window's change.
- **Held still while aimed at.** While the pointer is over the lanes, or focus is in them, the live
  window holds still where it was when the person came, so a block or a decision does not slide
  under the pointer; live blocks still grow, cut at the window's edge, and their times still tick.
  Once the pointer and focus have gone, the window slides on to now.
- **Phones and narrow boxes.** The lanes scroll sideways in their own box, which opens at its
  latest time (at now, while live). The lane names stay in view on the left as the lanes scroll,
  in a narrower column in a box under 32rem. The grid sits behind blocks and buttons.
- **Colour.** Handoff lines and their arrowheads, the now line, the grid, the lanes' edges, the
  end of each block and a live block's growing edge are 3:1 or more against what they are drawn
  on, in light and dark, and text is 4.5:1 or more. Every border has a style of its own, and the
  selection, a block's shadow and its lit ring and the axis labels' shifts are written with values
  of their own, so they draw in a shadow root as well.
- **Text from the data.** Lane and block names, captions and what a block asks are each isolated
  (`dir="auto"` with `unicode-bidi: isolate`), so a right-to-left override in one does not reorder
  the words after it, and the bidirectional controls and marks are left out of tooltips, labels and
  what a screen reader hears. A block's tooltip sets each part of the host's text apart between
  U+2068 and U+2069. Text that is not a string is drawn as the run tree draws it: a number as
  itself, anything else as none, and a block or lane with no name by its id.
- **Repeated ids.** In development, the lanes warn once for each set of ids given twice, naming the
  first 20 lane ids and block ids, their controls written as escapes.
- **Server rendering.** A server's clock and zone are not the viewer's. Without `now`, a live
  block is drawn as a mark at its start, with no running length and no now line, and without
  `timeZone` the axis and the times are written in UTC, until the page has hydrated; then the
  browser fills them in, on the viewer's clock and in the viewer's zone.
- **Keyboard.** The lanes are one Tab stop. On a block, Left and Right move along its lane, Home
  and End go to its first and last block, Up and Down go to the block in the lane above or below
  that shares the most time with it, and Enter or Space selects. Space never scrolls the page from
  a block, selectable or not. Tab goes on to a decision's buttons. A focused block has an outline
  of its own, apart from a selected block's ring.
- **Motion.** Nothing pulses on a loop: a live block shows it is live by growing into now, a step
  each second, by the now line and by its status. A running block's icon spins only where the
  person has not asked for reduced motion.

A host can show a project's runs in flight this way: a lane per run, its stage visits as blocks
handing on along the lane, a gate waiting as `needs-person` with its question as the `reason`, the
last half hour as the window, and no `onAnswer` when it does not answer gates.

### Fleet

```tsx
import { RunFleet } from '@dashworthy/ui-react/fleet';

<RunFleet runs={runsInFlight} onSelect={(node, run) => openVisit(run.id, node.id)} />;
```

Several runs side by side, a card each, as many to a row as fit at 17rem or more, and one to a row
in a narrower box. Each run is a `RunNode`, the root of its tree, mapped as for the run tree (see
[Mapping your runs](#mapping-your-runs)), and its card sums the tree up: its name and status, its
caption, its whole time (first start to last end, ticking while it is live), its `activity`, and
how many of its steps are running, need a person and have failed, counted as the run tree's bar
counts them, with its cost and tokens when it has them. A click on a card, or Enter or Space, opens
the run's tree under its card's row, and a second click folds it. One tree is open at a time:
opening another folds the first.

| Prop | |
| --- | --- |
| `runs` | The runs, in the order their cards are drawn. Ids are meant to be unique: the first run of an id is drawn, and a later one is left out. An entry that is not an object with an id is left out, and anything but a list is no runs. A number id is read as its text. |
| `openId` | The id of the run whose tree is open, when the app holds it (`null` for none). |
| `defaultOpenId` | The id of the run whose tree is open at first, when the app does not hold it. |
| `onOpenChange` | Called with the run a person opens, and with `null` when they fold its tree. |
| `onSelect` | Called with a card of the open tree and its run when the card is clicked, or on Enter or Space. Without it, the tree's cards are not selectable. |
| `selectedId` | The selected card's id in the open tree, when the app holds the selection (`null` for none). |
| `onAnswer` | Shows Approve and Reject in the open tree, called with the node, the answer and the run (see [Buttons](#buttons)). |
| `answerError` | The host's message on why the last answer from the open tree was not taken. |
| `onSteer` | Shows Stop and Retry in the open tree, called with the node, the steer and the run. |
| `steerError` | The host's message on why the last Stop or Retry from the open tree was not taken. |
| `now` | The app's clock, such as its server's time. Without it, the viewer's clock, and the open tree keeps to the same one. See server rendering below. |
| `timeZone` | The zone a time's tooltip is written in, on a card and in the open tree; pass the adapter's `timezone`. |
| `formatCost` | How a cost is written; US dollars by default. |
| `label` | The cards' accessible name; `Runs` by default. |

- **The open tree** is the run tree, drawn in a box that takes a whole row of the grid under its
  card's row; the cards after it fill the rest of that row, so the cards keep their order. It folds,
  lights its handoffs and answers and steers as the run tree does, and its cards' times tick on the
  fleet's clock, so a card and its tree agree. Its answer and steering buttons show only when the
  app passes `onAnswer` and `onSteer`. When the tree goes with focus in it (the app folds it, or its
  run leaves the data), focus goes back to its card, or to the cards' Tab stop.
- **Summary.** A bar over the cards counts the runs, and the runs running, needing a person and
  failed, by each run's own status, with every run's cost and tokens when they have them. Each
  card counts its run's steps.
- **Announcements.** A screen reader hears a run's status as it changes, and a run new since, as
  `Nightly import: Needs you.`: the changes within a second told together, the first three, each
  cut to 200 characters, then how many more. The runs there when the fleet first draws, and the
  first runs after none (while loading), are not told. The bar is no live region, so a change is
  told once.
- **Cards.** Each line of a card has a height of its own, so a card keeps its size as its run
  moves on. A long name, caption or activity is cut, and given whole in a tooltip. A run not
  started or stopped is drawn dashed, as the run tree draws one. A status the library does not know
  is drawn plainly, with its own name.
- **Many runs.** At most 2,000 cards are drawn, in order, as the run tree draws at most 2,000
  cards, and the open tree has its own budget. "Show more" draws the next 2,000, tells a screen
  reader how many it added, and takes focus to the first of them. A run the app opens is drawn
  even when the budget leaves its card out, after the others. A card draws again only when its run
  changes, when the host passes a new object for it; a tick draws again only the live runs' times
  and the open tree.
- **Text from the data.** Names, captions and activities are isolated (`dir="auto"` with
  `unicode-bidi: isolate`), and the bidirectional controls and marks are left out of tooltips,
  labels and what a screen reader hears. Text that is not a string is drawn as the run tree draws
  it: a number as itself, anything else as none, and a run with no name by its id. In
  development, the fleet warns once for each set of ids given twice, naming the first 20.
- **Server rendering.** Without `now`, a live run's time is left empty, and without `timeZone` a
  time's tooltip is written in UTC, until the page has hydrated; then the browser fills them in.
- **Keyboard.** The cards are one Tab stop: the card last focused, else the open card, else the
  first. Left and Up go to the card before, Right and Down to the card after, in order, and Home and
  End to the first and last; Enter or Space opens or folds a card's tree, and Tab goes on into the
  open tree. The second click of a double click does not fold the tree the first click opened. A
  focused card has an outline of its own, and the open card a primary outline on its edge.
- **Colour.** Text is 4.5:1 or more against a card, and a count's icon, the chevron that says a
  card opens, the open and focus outlines and the open tree's edge are 3:1 or more, in light and
  dark. Every border has a style of its own, and a card's shadow is written with values of its own,
  so the fleet draws in a shadow root as well.

A host can show a project's runs in flight this way, above its list of runs: a card per run, each
mapped as for the run tree, and no `onAnswer` or `onSteer` when it only watches its runs.

### Handoff relay

```tsx
import { HandoffRelay } from '@dashworthy/ui-react/handoff';

<HandoffRelay relay={relay} onSelect={(selection) => openDetail(selection)} />;
```

A run as a relay: a column for each step, in order, and between two steps a card for each handoff
the first gave, saying where it came from and went to, when, what it said and what it passed on.
What it passed on is grouped as files, sources, facts, decisions and notes, with items of no kind,
or of a kind this library does not know, last. A lost item, one that was meant to pass on and did
not, is struck through and says why. In a box narrower than 42rem the steps stack, each above the
handoffs it gave; in a wider one they sit side by side, and a relay wider than its box scrolls
sideways in its own region, fading out at each side there is more on.

A `RunRelay` is `{ id?, steps, handoffs }`. `steps` are `RunPart`s in order, a stage visit each,
and each step's card shows its name, caption, visit or attempt, status, time (ticking while live),
when it started and ended (with the date when that is not today), activity, and its cost and
tokens when it has them. Each handoff names the step that gave it (`from`) and the step it went to
(`to`) by id, with its `text`, `at` and `items`, each item `{ label, kind?, lost?, reason? }`, and
its own `id`. A handoff with no id (none, or `null`) is told apart by `from`, `to`, `at` and its
place among handoffs alike in those, never by its text, so a text that grows is the same handoff.
Pass the run's `id`, so that a switch to another run is drawn afresh, with nothing lit and nothing
selected, rather than as news; `null` is no id.

The relay reads its data once. A step or handoff that is not an object is left out, a list that is
not an array is empty, and each id keeps its first step or handoff, as the run tree keeps its first
node: give each step and each handoff an id of its own.

| Prop | |
| --- | --- |
| `relay` | The `RunRelay`. |
| `onSelect` | Called with `{ type: 'step', step }` or `{ type: 'handoff', handoff }` when a card is clicked, or on Enter or Space on its title. Without it, cards are not selectable. |
| `selectedId` | The id of the selected step or handoff, when the app holds the selection (`null` for none). It is marked with or without `onSelect`. Keep step and handoff ids apart. |
| `onAnswer` | Shows Approve and Reject in a needs-person step's dialog. |
| `onSteer` | Shows Stop on a live step and Retry on a failed or stopped one. |
| `answerError` | Why the host did not take the last answer: shown on the step it was for, or over the relay when nothing was sent in this run. A step takes one answer until the host moves it on, or sets or changes this. |
| `steerError` | The same for the last Stop or Retry. |
| `now` | The app's clock, such as its server's time. Without it, the viewer's clock. See server rendering below. |
| `timeZone` | The zone the times of steps and handoffs are shown in; pass the adapter's `timezone`. A moment with no offset is read as UTC whatever it is. A step's time dates its start and end in its tooltip when they fall on different days there. |
| `formatCost` | How a cost is written; US dollars by default. |
| `label` | The relay's accessible name; `Handoffs` by default. |

- **Where a handoff sits.** Right after the step that gave it, wherever it went, so the relay
  reads from left to right; one from outside the relay sits right before the step it went to.
  Those that name no step of the relay go in one "Unknown step" column at the end. Its card names
  both ends it knows. "No steps yet" shows only when there are no steps and no handoffs.
- **Items.** A card shows the first five items of each kind, and 200 more on each press of "Show
  more", which stays while more remain, with focus on the first item each press shows. A bar over
  the relay counts its steps, its handoffs, the items passed on and those lost.
- **Shadow roots.** Every border and outline has a style of its own, and the shadows, the lit
  ring and the fade are written out, so the relay draws in a shadow root that holds the CSS, as
  the run tree does. A selected card has a 2 px outline in the primary colour; a card that "Show
  more" moves focus to has its own outline, 4 px further out.
- **Size.** The relay draws at most 2,000 cards (steps and handoffs, in reading order), then a
  "Show more" button that draws 2,000 more, says what it added and moves focus to the first. A
  tick draws only the live steps' times.
- **Handoffs arriving.** When a handoff arrives, its card shows an inset ring and the arrow into
  its gap lights up for a moment: at most 100 of those that arrive together, the most recent. A
  screen reader hears who handed what to whom, once a second for what arrived in it: the first
  three, each cut to 200 characters, and how many more. The first data that holds anything is
  history and lights nothing, so a relay drawn empty while it loads does not light what fills it.
  Nor do the handoffs of another run: one with another `id` or, without ids, one that shares no
  step with the relay before.
- **Answers and steering.** Stop, Retry, Approve and Reject are the run tree's. A pointer's click
  counts only once the button has stood half a second where it is, in its run and at its place
  among the cards, so a handoff that arrives before a step and moves its Stop makes it wait again;
  the second click of a double click never counts, and a key press counts at once. A step takes
  one answer and one Stop or Retry until the host moves it on or passes a new `answerError` or
  `steerError`, which shows on the step it was for.
- **Text from the data.** Step names, captions and activities, what a handoff said and its items
  are each isolated (`dir="auto"` with `unicode-bidi: isolate`), so a right-to-left override in one
  does not reorder the words after it, and the bidirectional controls are left out of tooltips,
  labels and what a screen reader hears. A step with no name shows its id, and a value that is
  not text (a null, an object) shows as nothing. A tooltip that joins names with the relay's own
  words sets each name apart (U+2068 … U+2069). Ids given twice are named in a warning in
  development.
- **Server rendering.** A server's clock and zone are not the viewer's. Without `now`, a live step
  shows no time, and without `timeZone` the times are written in UTC, until the page has hydrated;
  then the browser fills them in, on the viewer's clock and in the viewer's zone.
- **Keyboard.** Tab reaches the relay's region (to scroll it), each card's title when cards are
  selectable, and their buttons. On a title, the arrow keys move to the next or previous card in
  reading order, Home and End go to the first and last, and Enter or Space selects. A focused
  title, button or region has an outline of its own, apart from a selected card's ring. When an
  answer, Stop or Retry moves a step on, so the button pressed goes, focus goes back to the step's
  title, or to the relay's region when cards are not selectable.

Map a workflow's transitions onto it: a stage visit is a step, and a transition is a handoff from
the visit it left to the visit it entered, its values as facts and the files it saved as files:

```ts
import type { RunRelay } from '@dashworthy/ui-react/handoff';

const relay: RunRelay = {
  id: 'run-81',
  steps: [
    { id: 'draft/1', name: 'Draft', caption: 'stage', status: 'done',
      start: '2026-12-22T14:00:00Z', end: '2026-12-22T14:05:38Z' },
    // Live: no end yet, so its time runs to now.
    { id: 'edit/1', name: 'Edit', caption: 'stage', status: 'running', start: '2026-12-22T14:05:38Z' },
  ],
  handoffs: [
    { id: 'transition-12', from: 'draft/1', to: 'edit/1', text: 'A first draft, ready to edit',
      at: '2026-12-22T14:05:38Z',
      items: [
        { label: 'notes/release-4.2.md', kind: 'file' },
        { label: 'sections: 6', kind: 'fact' },
        { label: 'commit 1a2b3c4', kind: 'source' },
      ] },
  ],
};
```

Leave `lost` out if your runs hand on everything they record: nothing is then struck through.

### Timeline

```tsx
import { Timeline } from '@dashworthy/ui-react/timeline';

<Timeline rows={rows} timeZone={adapter.timezone} onSelect={(bar) => openVisit(bar.id)} />;
```

A Gantt of a run: a panel of rows beside a time axis with a header of two rows. A row is a stage
of the run, in order, with the rows nested under it after it (a group's stages, a parallel
stage's branches or a fan-out's items). Its bars are the stage's visits, and a gate's wait or a
command's run on it, each drawn from its start to its end in its status's colour and icon. Bars
that overlap on a row (a branch's visit and the command run inside it) stack into lanes, and the
row grows to hold them. A live bar grows into now, where a line is drawn. The timeline is
read-only: no dragging, resizing or editing.

A row is a `TimelineRow`: `id`, `name`, `bars` (each a `RunPart`, the fields of a `RunNode`
without `children`) and `children` (rows). A bar's `start` and `end` are read as the run tree reads
them. Row ids are unique across the timeline, and so are bar ids; an id is a string, or a finite
number, which the timeline holds as its text (`onSelect` still gets your own objects). A
`selectedId` or a `defaultCollapsed` id may be a number too, read as its text. If a row id
repeats, the first row with it, depth first, is drawn, and a later one is left out with the rows under it; a repeated bar
id likewise keeps its first bar. Both come with a warning in development, which names the first
20 of each, with any control or bidirectional character in them written as `\u{…}`, and counts
the rest. A row sent without `bars`, or with `bars: null`, has none.

| Prop | |
| --- | --- |
| `rows` | The `TimelineRow`s, in order. |
| `onSelect` | Called with a bar and its row when the bar is clicked or tapped, or on Enter or Space. Without it, bars are not selectable. |
| `selectedId` | The selected bar's id, when the app holds the selection (`null` for none). It is marked with or without `onSelect`. |
| `now` | The app's clock, such as its server's time. Without it, the viewer's clock. See server rendering below. |
| `defaultCollapsed` | Ids of the rows that start collapsed. |
| `timeZone` | The zone the axis and a bar's times are shown in; pass the adapter's `timezone`. |
| `label` | The grid's accessible name; `Timeline` by default. |
| `className` | Classes for the timeline's outer box, such as a fixed height (`h-96`) in which its rows scroll under the header. |

- **Axis.** The axis fits the whole run, from its first start to its last end (or now) with a
  little room either side, at least ten seconds. Its ticks are as close as their labels allow:
  every second up to every year, on the zone's own minutes, hours, days, months and years, and
  every few years past that, grouped in the header's top row by the minute, hour, day, month or
  year. At a clock change the ticks follow the zone's clock: an hour the clocks skip has no tick
  or cell, and an hour they go through twice has both. Times carry their date when the window
  crosses midnight in the zone, so a ten-minute run at 11:55 PM is dated.
- **Live runs.** While a bar is live, the axis leaves room ahead of now and grows by a tenth when
  now comes close to its end, so most ticks of the clock move only the live bars. A live bar's
  growing end is marked by an edge in the foreground colour, 3:1 or more against its fill and the
  page; nothing pulses or loops.
- **Zoom.** Zoom in and Zoom out halve and double the time each pixel shows, up to about 400px a
  second or an axis a million pixels wide, whichever comes first, keeping the moment in the
  middle of the view in the middle; the axis then scrolls sideways in its own box, under the row
  panel, and only the ticks near the part in view are drawn. Zoomed into a live run, the axis
  keeps its scale as the run grows, and what is in view stays where it is; it is never narrower
  than it fits. Rows of another run (another first row, or another first start) start at Fit.
  Fit shows the whole run again.
- **Lanes.** A bar is drawn at least 4px wide, and bars are packed into lanes by what they are
  drawn over, so a gate answered within its second and a command that starts in that second sit
  in two lanes. A bar's label stays beside the row panel while the bar runs on past it.
- **Narrow screens.** The row panel takes 224px, or 40% of the box where that is less, so a phone
  keeps most of the width for the axis.
- **Collapsing.** A row with rows under it has a button that collapses it. Collapsed, the button
  counts the rows inside and shows the most urgent status among their bars. Collapsing never
  rescales the axis.
- **Many rows.** The first 2,000 rows shown are drawn, in reading order (the rows in a collapsed
  row do not count). After them, a "Show 2,000 more rows" button draws the next 2,000 and says how
  many it drew; when it draws the last, the focus goes to the first of them. Rows of another run
  start at 2,000 again. As the axis, the page or the window moves, only the labels of the rows in
  view are moved: the rows in the timeline's box and on the screen, so a box with no fixed height,
  as tall as its rows, moves no more of them than a fixed one.
- **Tooltips.** A bar's tooltip, on hover or focus, gives its name, status, start, end, length,
  and why it failed or what it asks. On a touch screen, where a tooltip does not open, a tap on a
  bar opens the same details in a popover (and selects the bar, with `onSelect`). A tooltip holds
  the first 280 characters of a reason; the popover holds all of it, scrolling within the screen.
  A bar's accessible name holds the same times, and its description all of the reason, so nothing
  is only in the tooltip.
- **Colours.** Each bar has its status's colour and icon, an edge that stands 3:1 or more against
  the page in both themes, and a label 4.5:1 or more on its fill. A status this library does not
  know is drawn plainly, with a neutral icon.
- **Keyboard.** The grid is one tab stop, the WAI-ARIA treegrid pattern. On a row, Down and Up
  move through the rows shown, Home and End go to the first and last, Right expands a row or goes
  to its first bar, Left collapses it or goes to its parent, and Enter or Space toggles it. On a
  bar, Right and Left move along the row's bars in time order (Left from the first goes back to
  the row), Home and End go to the row's first and last, Down and Up go to the bar nearest in time
  on the row below or above (or to that row, when it has none), and Enter or Space selects. The
  focused row or bar has an outline of its own, apart from the selected bar's ring, and a row
  focused in a box of fixed height scrolls clear of the sticky header and row panel. A click on a
  row's collapse button leaves focus on the row.
- **Text from the data.** Row and bar names, captions and reasons are read as text: a number is
  written out, and anything else (null, an object) is none. A name with no text shows the row's
  or bar's id. Each is isolated where it is shown (`dir="auto"` with `unicode-bidi: isolate`).
  Titles and labels leave out the bidirectional controls and the marks U+200E, U+200F and U+061C,
  and a title that joins a name with the timeline's own words, such as a collapse button's, sets
  the name apart between U+2068 and U+2069, so a right-to-left name cannot move the count after
  it. Accessible names are read in order, and stay plain.
- **Server rendering.** As in the run tree: without `now`, a live bar is drawn as a mark at its
  start with no running length, and without `timeZone` the axis and times are in UTC, until the
  page has hydrated; then the browser fills them in, on the viewer's clock and in the viewer's
  zone.

Build the rows from what your app records: a row per stage of the run's flow, a bar per visit
from when it was entered to when it was left, a gate's wait from when it began waiting to when
it was answered, and a command's run from when it started to its result:

```ts
import type { TimelineRow } from '@dashworthy/ui-react/timeline';

const rows: TimelineRow[] = [
  // A stage visited twice: two bars on its one row.
  { id: 'edit', name: 'Edit', bars: [
    { id: 'edit/1', name: 'Edit', status: 'done', visit: 1,
      start: '2026-12-22T14:00:00Z', end: '2026-12-22T14:02:10Z' },
    { id: 'edit/2', name: 'Edit', status: 'done', visit: 2,
      start: '2026-12-22T14:04:00Z', end: '2026-12-22T14:05:30Z' },
  ] },
  // A parallel stage: its branches are rows under it, a branch's command run a bar beside its visit.
  { id: 'verify', name: 'Verify',
    bars: [{ id: 'verify/1', name: 'Verify', status: 'failed',
      start: '2026-12-22T14:02:10Z', end: '2026-12-22T14:03:34Z' }],
    children: [
      { id: 'links', name: 'Links', bars: [
        { id: 'links/1', name: 'Links', status: 'failed',
          start: '2026-12-22T14:02:10Z', end: '2026-12-22T14:03:34Z' },
        { id: 'check-links/1', name: 'check-links', caption: 'command', status: 'failed',
          start: '2026-12-22T14:02:11Z', end: '2026-12-22T14:03:33Z', reason: 'Exit code 1.' },
      ] },
    ] },
  // A gate waiting on a person: no end yet, so its bar grows into now.
  { id: 'sign-off', name: 'Sign-off', bars: [
    { id: 'sign-off/1/gate', name: 'Waiting for an approval', caption: 'gate',
      status: 'needs-person', start: '2026-12-22T14:05:40Z' },
  ] },
];
```

A bar not started, or with no start, is left out; one that ended without an end time is drawn as
a mark at its start. With nothing started, the timeline says so.

### Run timeline

```tsx
import { RunTimeline } from '@dashworthy/ui-react/run-timeline';

<RunTimeline run={run} timeZone={adapter.timezone} onSelect={(step) => openLogs(step.id)} />;
```

The run tree shows how a run is built. The run timeline tells it as a story: an ordered list of
its steps, from top to bottom in the order they started. Each step has a status marker on a rail,
and shows its name, its status in words, who ran it, when it started (how long ago, and the time
of day in the zone), how long it took, the handoff it was given, and what it came to or why it
failed.

It takes a run tree's `RunNode` as it is. A `RunTimelineStep` is a `RunNode` that can also hold:

| Field | Type | |
| --- | --- | --- |
| `by` | `RunActor?` | Who ran it: a `name`, a `kind` (`person`, `worker`, `tool` or `external`) and a `caption`, such as a worker's agent or model. |
| `gate` | `RunGate?` | The gate it stops at: its `question` and, once it is answered, the `answer` (`approve` or `reject`), who answered (`by`), when (`at`) and why (`reason`). |
| `attempt`, `maxAttempts` | `number?` | Which attempt this is, and how many it may take, for "Attempt 2 of 3". |
| `earlierAttempts` | `RunTimelineStep[]?` | The attempts before this one, oldest first, each with an id of its own. Keep the step's own id from one attempt to the next. |

| Prop | |
| --- | --- |
| `run` | The root step; its children are the steps. Null while it loads. |
| `onSelect` | Called with a step (a sub-step or an earlier attempt too) when it is clicked, or on Enter or Space on its name. Without it, steps are not selectable and their names are not buttons. |
| `selectedId` | The selected step's id, when the app holds the selection (`null` for none). It marks one step: the one the person selected when it has this id, else the run's own step with it, else the first earlier attempt's. Without it, the timeline remembers the last step selected. |
| `onAnswer` | Shows Approve and Reject on a gate that waits. A gate takes one answer (see Gates below, and [Buttons](#buttons)). |
| `answerError` | The host's message on why the last answer was not taken: null as you send, the message when it fails (see [Buttons](#buttons)). It is for the gate answered last, shows in an alert of its own beside that gate's step, and lets that gate take an answer again. |
| `onSteer` | Shows Stop on a live step and Retry on a failed or stopped one. After a press, Retry says "Retrying…" until the host says it was not taken or the step moves on, and Stop says "Stopping…" for 3 s. |
| `steerError` | The host's message on why the last Stop or Retry was not taken: null as you send, the message when it fails. It is for the step steered last, shows beside that step, and lets its Retry take a press again. |
| `now` | The app's clock, such as its server's time. Without it, the viewer's clock. See server rendering below. |
| `defaultExpanded` | Ids of the steps whose sub-steps show at first, as well as those that open by themselves (see below). |
| `timeZone` | The zone the times of day are written in; pass the adapter's `timezone`. A moment on another day than now has its date in front. |
| `loading` | With no run yet, the steps' place holds a skeleton. |
| `error`, `onReload` | Why the run could not be loaded, in an alert in place of the steps, or over them when there is a run. With `onReload`, the alert has a Try again button. |
| `label` | The list's accessible name; the run's name by default. |

- **Rail.** The connector under a step is solid where the run has gone on past it and dashed where
  it has not yet. Steps not started yet are muted. A run that has ended has an end marker with
  its status, when it ended and its `reason`, with steps or without. "No steps yet." shows only
  while a run with no steps has not ended; the summary over the list shows either way.
- **Clock.** A live step's time ticks each second, and only the times draw again on a tick. When
  nothing is live, how long ago each step started moves on each half minute.
- **Gates.** A gate that waits is in an amber box that says "Waiting for an answer", with its
  question and, with `onAnswer`, Approve and Reject, named with the attempt from the second
  ("Approve Deploy, attempt 2"). A gate takes one answer: once one is pressed, both buttons are
  disabled, and the one pressed says "Approving…" or "Rejecting…". They stay so until the host
  says the answer was not taken (see [Buttons](#buttons)), or the gate moves on to another visit
  or attempt, or another run comes. A new run object for the same gate does not count, and
  neither does its step going on and coming back to wait, `error`, Try again, or a change to the
  step's reason or the question. The host's message stands beside the gate's step, even once the
  step has moved on, and over the timeline when the step is not drawn (in a closed branch, past
  the budget, above where the timeline is drawn from, or gone).
  An answered gate shows Approved or Rejected, who answered, when, and their reason. An `answer` that is neither `approve` nor `reject` shows as
  "Answered" with its text, cut to 40 characters, and an empty one is no answer, so the gate still
  waits. A `needs-person` step with no `gate` shows its `reason` as the question.
- **Retries.** A step on a second or later attempt says "Attempt 2 of 3", and a button under it
  opens its earlier attempts, each with why it failed. Earlier attempts are history: nothing in
  them, at any depth, has Approve, Reject, Stop or Retry, and their gates show only the question
  and the answer.
- **Sub-steps.** A group's stages, a parallel stage's branches and a child run's steps are behind
  a button that counts them. Closed, the button shows the icon and the words of the most urgent
  status under it. A branch with something running, waiting, needing a person or failed opens by
  itself, down to 8 levels under the run; if the reader closes it, it stays closed until a step
  under it newly needs a person or fails.
- **Depth.** The timeline decides how deep it draws as it draws, as the run tree does, so a run
  that comes back nested deeper in an update is never drawn open first. A step 64 levels under
  the step the timeline is drawn from opens neither its sub-steps nor its earlier attempts in
  place, whatever the app or the run opened. Its button says how many more are nested and offers
  "Open from here", which draws the timeline from that step, under a row with "Back to the top",
  how many levels lie between, and the three steps just above it; focus goes to the step. As the
  run moves on, a step 64 levels under the run or deeper stays open only if the reader opened it.
  So the timeline never draws more than 64 levels: React commits nested elements by recursion,
  so a chain drawn open overflows the stack a few hundred levels down.
- **Width.** The timeline draws at most 2,000 steps at a time, as the run tree draws at most
  2,000 cards, counted breadth first: the run's own steps, then what is open under them. A list
  drawn in part says how many more it holds, with a button that draws up to 2,000 more. A branch
  the count reaches with none left shows folded, with its count, and a press draws it. So a run
  of 30,000 steps, or a step's 50,000 earlier attempts opened, draws 2,000, and a tick stays
  short.
- **Live updates.** Map again whenever the run changes and pass the new run. The timeline keeps
  what is open and selected by each step's place in the run: its id among the run's own steps, or
  its id and its earlier attempt's, never a bare id, so a step in an earlier attempt that shares an
  id with a live one is apart from it. It does not scroll. Steps keep to the order they started,
  so a step that arrives late with an earlier start goes in by its start, not at the end.
- **Buttons that just appeared or moved.** Approve, Reject, Stop and Retry share the run tree's
  guards (see [Buttons](#buttons)). A pointer's click counts only when its press began half a
  second or more after the button appeared, or after it last moved on the screen: when a step
  goes in above it, one above grows or shrinks (sub-steps that go in, a failure that goes), an
  alert or the row of levels goes in over the steps, or the host's page grows above the
  timeline. A scroll, of the steps or of the page, does not count. The timeline measures its
  buttons only while the pointer is over it, as the tree does. A press that began before a move
  never counts, so a click meant for what was there before does not land on it. A click
  with no press on the button before it, from the keyboard or a screen reader (Firefox's has no
  pointer events), counts at once. The second click of a double click on Stop or Retry never
  counts.
- **Screen readers** hear each change of status, politely, but never a clock tick and nothing on
  the first load. Changes are gathered for a second and then told together, each step once, as
  it then is: the first three, each cut to 200 characters, and how many more. A waiting gate that
  asks again on its next visit or attempt says so, with its question ("Deploy asks again
  (attempt 2): …").
- **Another run.** A run with another id starts afresh, with nothing open, selected, pending or
  heard, and its steps and buttons are drawn anew, so focus does not stay on the last run's
  buttons. A gate's buttons are drawn anew too when its step's name changes, or another step
  takes its id.
- **Text from the data.** Each text a step or the run carries (its name, caption, reason and
  activity, who ran it, its handoff, and its gate's question, who answered and why) is made text
  once, as the run is indexed: a string as it is, a number written out, and anything else (null,
  an object, an `Error`) as no text, so a host's mistake draws nothing rather than unmount the
  page. A step with no name is named by its id, and so is a run with no name in the list's label.
  Each is isolated where it shows (`dir="auto"` with `unicode-bidi: isolate`), so a right-to-left
  override in one does not reorder the words after it. Tooltips and labels leave out the
  bidirectional controls and marks, and a tooltip that joins text from the data with the
  timeline's own words, such as a handoff's, sets the data apart with U+2068 and U+2069. A name
  cut short has its whole text in its tooltip, and a failure longer than three lines has a Show
  all button.
- **Server rendering.** A server's clock and zone are not the viewer's. Without `now`, a step
  shows no "ago" and a live step no running time, and the times of day are written in `timeZone`,
  or UTC without one, until the page has hydrated; then the browser fills them in, on the viewer's
  clock and in the viewer's zone. Pass `now` to draw them on the server too, but the timeline then
  keeps to that clock and does not tick, so pass a moving one.
- **Motion.** The spinner of a running step and the fade-in of a new step play only when the
  viewer has not asked for reduced motion. The loading skeleton does not pulse then either.
- **Keyboard.** Tab goes through each step's buttons in reading order. With `onSelect`, each name
  is a button too: on a name, Down and Up go to the next and previous step's name, Home and End to
  the first and last, and Enter or Space selects. When an answer, Stop or Retry moves a step on, so
  the button pressed goes, focus goes back to the step's name, or to the step when names are not
  buttons. A focused name, Show all, button that opens sub-steps or attempts, or step has an
  outline of its own, apart from the selected step's ring.

For a gate, an attempt and who ran a step, add to the tree that [Mapping your runs](#mapping-your-runs)
builds:

```ts
import type { RunTimelineStep } from '@dashworthy/ui-react/run-timeline';

const steps: RunTimelineStep[] = [
  // The third attempt of a stage, run by a worker, with the two that failed before it.
  { id: 'test/1', name: 'Test', caption: 'stage', status: 'running', attempt: 3, maxAttempts: 3,
    by: { name: 'tester', kind: 'worker', caption: 'Claude Code' },
    start: '2026-12-22T14:04:00Z',
    earlierAttempts: [
      { id: 'test/1#1', name: 'Test', status: 'failed', attempt: 1, reason: '2 tests failed.',
        start: '2026-12-22T14:02:00Z', end: '2026-12-22T14:03:00Z' },
      { id: 'test/1#2', name: 'Test', status: 'failed', attempt: 2, reason: '1 test failed.',
        start: '2026-12-22T14:03:00Z', end: '2026-12-22T14:04:00Z' },
    ] },
  // A gate, answered.
  { id: 'sign-off/1', name: 'Sign-off', caption: 'gate', status: 'done',
    start: '2026-12-22T14:06:00Z', end: '2026-12-22T14:09:00Z',
    gate: { question: 'Publish the release notes for 4.2?', answer: 'approve', by: 'Release lead',
      at: '2026-12-22T14:09:00Z', reason: 'Checked the links myself.' } },
];
```

### Inbox

```tsx
import { RunInbox } from '@dashworthy/ui-react/inbox';

<RunInbox runs={runs} timeZone={adapter.timezone} onOpen={(run) => router.visit(runUrl(run.id))} />;
```

A calm inbox of background work: a column of runs in flight, one of runs waiting on a person, and
one of runs that have ended, side by side as a board, or one under another as a list. Each run is
a `RunNode`, and only its own fields show: its children are not drawn. A card shows the run's
name and `caption` (such as its project and flow), its status and time, its `activity`, and what
it asks a person, or why it ended or waits, from its `reason`. It unfolds to the run's last
`steps`, each with its status and when. Answer, steering and Open buttons show only when the app
passes their callbacks.

| Column | Its runs' statuses |
| --- | --- |
| Running | `running`, `waiting`, `not-started` (queued), and a status this library does not know |
| Needs you | `needs-person` |
| Ended | `done`, `failed`, `stopped` |

| Prop | |
| --- | --- |
| `runs` | The `RunNode`s, each in its status's column, in the order given. Ids are meant to be unique: the first run of an id is drawn, and a later one is left out, as is an entry that is not an object with a string or number id. A numeric id is read as its text. Callbacks get your own objects. |
| `layout` | `'board'` (the default), the columns side by side in a box 48rem wide or more and one under another below that, or `'list'`, one under another at any width. |
| `onLayoutChange` | Shows Board and List over the inbox, the one shown pressed, and is called with the one the person picks. Hold the layout and pass it back as `layout`. |
| `onOpen` | Shows Open on each card, called with its run, such as to go to its page. |
| `onAnswer` | Shows Approve and Reject under what a run waiting on a person asks, called with the run and the answer. See the run views' Buttons above. A run takes a new answer once its status changes or it asks a new question, so keep its `reason` the same while one gate waits. |
| `answerError` | Why the last answer sent was not taken: shown on the run it was for, or over the inbox when that run is not drawn or nothing was sent. |
| `onSteer` | Shows Stop on a live run and Retry on a failed or stopped one, called with the run and the steer. |
| `steerError` | Why the last Stop or Retry was not taken, shown as `answerError` is. |
| `now` | The app's clock, such as its server's time. Without it, the viewer's clock. See server rendering below. |
| `timeZone` | The zone a run's start and end and its steps' times are written in; pass the adapter's `timezone`. A moment with no offset is read as UTC whatever it is. |
| `label` | The inbox's accessible name, a region's; `Inbox` by default. |

- **Calm.** Nothing moves on its own: a card keeps its place in its column, in the order you give,
  and moves only when its run's status puts it in another column. Nothing pulses or lights up; a
  running run's icon spins only where the person has not asked for reduced motion. Each column
  counts its runs beside its title, and says so when it holds none.
- **Times.** A card's time is how long the run has run: to now while it is live, ticking each
  second, or to its end. Its title gives the start and end, dated when they fall on different
  days. A run not started, or with no start, shows no time. A tick draws only the live runs'
  times, not their cards.
- **Last steps.** A card with `steps` has a button that unfolds them, saying how many: the last 20
  at most, oldest first, with how many earlier ones are not shown. Each step shows its `label`,
  its status's icon (its status in words for a screen reader) and its `at`, as a time of day, and
  dated when it is not today. A step that is not an object, or has no label, is left out. What is
  unfolded stays unfolded, by run id, as the runs change.
- **Answers and steering.** A run waiting on a person shows what it asks, `Asks:` and its
  `reason`, and, with `onAnswer`, Approve and Reject beside it. With `onSteer`, a live run (running,
  waiting or needing a person) has Stop, and a failed or stopped one Retry. They are the run views'
  own buttons, with the same guards: a pointer's click counts once they have stood half a second
  where they are, and a run takes one answer, and one Retry, until the host moves it on or passes
  its message. When an answer or a steer moves a card to another column, focus follows it there.
- **Screen readers.** The inbox is a region, each column a group named by its title and count
  (`Needs you, 1 run`), and each card a list item named by its run's name and described by its
  status, time, caption, activity and what it asks or why it ended. Runs that come to need a person
  or end are told: those that arrive within a second together, each as it then is (`Ship 4.2 to
  staging needs you. Nightly build failed.`), the first three and how many more. The runs the inbox
  first draws are not told, nor are those of the first runs after an inbox drawn empty (while
  loading).
- **Many runs.** The inbox is for a few dozen runs. It draws at most 2,000 cards at first, as the
  run tree draws at most 2,000, shared out between its columns: each column draws an even share,
  and a column with fewer leaves the rest to the others. A column with more has a "Show more"
  button that draws 2,000 more of it, says how many it added, and takes focus to the first of them.
- **Phones and narrow boxes.** In a box under 48rem the board's columns stack, and a card's status
  and time move under its name when they do not fit beside it. Names, captions and activities are
  cut to a line, with the whole of each in its title; what a run asks, why it ended and its steps
  wrap, a word with no break in it too, so nothing scrolls sideways at 320px.
- **Colour.** Text is 4.5:1 or more on what it is drawn on, and a question's border, the layout
  buttons' edges and every focus outline are 3:1 or more, in light and dark. Every border has a
  style of its own, and a card's shadow and outlines are written with values of their own, so they
  draw in a shadow root as well.
- **Text from the data.** Names, captions, activities, reasons and step labels are each isolated
  (`dir="auto"` with `unicode-bidi: isolate`) where they are shown, and the bidirectional controls
  and marks are left out of titles, labels and what a screen reader hears. Text that is not a
  string is drawn as the run tree draws it: a number as itself, anything else as none, and a run
  with no name by its id.
- **Repeated ids.** In development, the inbox warns once for each set of ids given twice, naming
  the first 20, their controls written as escapes.
- **Server rendering.** Without `now`, a live run shows no time, and without `timeZone` the times
  are written in UTC, until the page has hydrated; then the browser fills them in, on the
  viewer's clock and in the viewer's zone.

A host can make its dashboard a person's inbox this way: the runs of the projects they are in that
are in flight or ended in the last day, a few dozen at most, each with its project and flow as the
`caption`, its latest events as `steps`, a gate waiting as `needs-person` with its question as the
`reason`, Open going to the run's page, and no `onAnswer` or `onSteer` when it does not answer
gates or steer runs:

```ts
import type { RunNode } from '@dashworthy/ui-react/inbox';

const runs: RunNode[] = [
  { id: 'run-209', name: 'Ship 4.2 to staging', caption: 'acme-api · deploy',
    status: 'needs-person', start: '2026-12-22T13:42:00Z',
    activity: 'Gate: staging sign-off',
    reason: 'Deploy build 4.2.0-rc.3 to staging? The smoke tests passed.',
    steps: [
      { id: 'e-1', label: 'Built 4.2.0-rc.3', at: '2026-12-22T13:45:00Z', status: 'done' },
      { id: 'e-2', label: 'Waiting for staging sign-off', at: '2026-12-22T13:55:00Z', status: 'needs-person' },
    ] },
  { id: 'run-205', name: 'Migrate the billing tables', caption: 'acme-api · migrate',
    status: 'failed', start: '2026-12-22T13:13:00Z', end: '2026-12-22T13:19:00Z',
    reason: 'Migration 0042 timed out after 300 s on the orders table.' },
];
```

## Develop

```bash
git clone git@github.com:dashworthy/ui-react.git
cd ui-react
npm ci              # installs from the lock file
npm run build       # builds dist/ with tsup
npm run storybook   # http://127.0.0.1:6006
npm test            # typecheck, tests (every story renders), build, Storybook build
```

Developing needs Node 22.22.2 or later on 22, or 24.15.0 or later on 24 (jsdom 31's floor; Node 23 and 25 do
not meet it). `devEngines` in `package.json` makes `npm ci` stop on any other Node, and `.nvmrc` names 24.15.0.
Only development runs these packages; an app that installs the package gets `dist/`, or `src/` from git
(see [From git](#from-git)), and needs none of this.

Stories live next to their components (`*.stories.tsx`). Storybook supplies a fake adapter
(`.storybook/fake-adapter.ts`); a story sets its server's answers under `parameters.adapter`.

GitHub Actions runs `npm ci` and `npm test` on Node 22, on Ubuntu and Windows, for every pull
request and every push to `0.x`.

## Release

### Before the first publish

A package on GitHub Packages does not take its repository's visibility. A package published from
a machine starts private, and a public package can never be made private again. So, once:

- [ ] In the organization's settings, under **Packages › Package creation**, turn off **Public**,
  so no one in the organization can create a public package.
- [ ] Make sure the organization owns the `dashworthy` name on npmjs.com, so nobody else can
  publish `@dashworthy/*` there. An app whose `.npmrc` lacks the scope line would install such a
  package from npmjs.org instead (dependency confusion).
- [ ] In the repository's settings, under **Secrets and variables › Actions › Variables**, set
  `RELEASE_FIRST_PUBLISH` to `true` for the first release only. The release guard counts the
  registry's 404 as "never published" only while it is set, as a token without access, an
  organization setting or a fault also gets a 404. Delete it once the first version is out: the
  next release refuses while it is still set. From a machine, pass `--first-publish` instead.
- [ ] After the first publish, check on the package's page that it is private. Then, under
  **Package settings › Manage Actions access**, give each app's repository the **Read** role.

### From GitHub

1. Set the new version in `package.json` (`npm version minor --no-git-tag-version`) in a pull
   request, and merge it into `0.x`.
2. On GitHub, publish a release from `0.x` with the tag `v` and the version, such as `v0.2.0`.
   For a pre-release, also tick **Set as a pre-release**. The tag must be on `0.x`'s own line:
   the merge commit of the pull request, or a commit made on `0.x`, not a commit from inside a
   merged branch.

The `publish` workflow then runs two jobs:

1. **build**, whose token can only read packages:
   1. reads the registry's dist-tags and versions with the read token, in the one step that holds
      it (the checkout also gets the job's read-only token, and keeps no credentials);
   2. runs the release guard, [`scripts/release-guard.mjs`](scripts/release-guard.mjs), before
      `npm ci`, so a release it refuses runs no dependency's code. It refuses a release whose tag
      is not `v` and `package.json`'s version, a commit off `origin/0.x`'s first-parent line, or a
      changed working tree;
   3. runs `npm ci` and `npm test` with no token, checks that the working tree is still clean,
      and packs the package with `npm pack` into a folder the step makes. GitHub keeps the
      tarball for 7 days.
2. **publish**, whose token can write packages. It does not trust the build, which ran
   dependency code, and takes nothing from it but the tarball:
   1. checks out the release commit itself, with no Node setup, no `npm ci` and no build:
      `scripts/`, `package.json`, and the other files npm packs from outside `dist/`:
      `README.md`, `LICENSE.md`, `src/theme.css` and `src/docs.css`;
   2. under the publish lock, runs the guard's tag and first-parent checks again, reads the
      release from GitHub for its **pre-release** box as it is now, reads the registry, and
      chooses the dist-tag;
   3. reads the tarball strictly: only files and folders, each a plain path under `package/`,
      each once. It holds only `package.json`, `dist/`, `src/theme.css`, `src/docs.css` and the
      README and LICENSE: npm makes manifest fields from other files, such as an install script
      from a `*.gyp` file. It leaves out the rest of `src/` and `.storybook/fake-adapter.ts`, which
      npm packs for an install from git. Every file outside `dist/` must be this checkout's, byte for byte, and its
      `package.json` without `"private"` must be this checkout's without `"private"`, so the
      build cannot change the name, the version or `publishConfig`;
   4. rebuilds the tarball from what it read, with `"private"` lifted, and publishes it with
      `npm publish <absolute path> --ignore-scripts --tag <dist-tag>`, from a fresh folder that is
      also npm's `--prefix`, with a fresh npm config of two lines and an empty global config. npm
      reads a relative path such as `release/x.tgz` as a GitHub repository, which it would clone,
      build and publish, so the guard refuses one.

| Release | Dist-tag | Install it with |
| --- | --- | --- |
| A version with a pre-release part, such as `0.2.0-next.1`, or a release marked as a pre-release | `next` | `npm install @dashworthy/ui-react@next` |
| A version above the registry's `latest` | `latest`, and its line's tag too | `npm install @dashworthy/ui-react` |
| Any other version while the major is 0, such as a fix to 0.2 | `release-0.<minor>`, such as `release-0.2` | `npm install @dashworthy/ui-react@release-0.2` |
| Any other version from 1.0 on | `release-<major>`, such as `release-1` | `npm install @dashworthy/ui-react@release-1` |

So `latest` never moves back to an older version, and each 0.x line has its own tag, as each
minor version can break. A version that goes out under `latest` also moves its line's tag, so
`release-0.2` names 0.2.0 from its release on. `next` and a line's tag only move forward: the
guard refuses a version at or below the one they name.

When you untick **Set as a pre-release** on a published release, GitHub sends `released`, and the
workflow's **check-latest** job, with the read token and no lock, checks whether `latest` must
move: to that version if it is published and above `latest`. Only then does the **move-latest**
job run, under the lock, read the registry again, and move `latest` and the version's line tag.
Both check out the release commit the same way, and install and build nothing.

GitHub also sends `released` with every release published as a release, at the same time as
`published`, so check-latest runs while the build is still going, and move-latest does not run:

- For a version at or below `latest`, such as a fix to an older line, check-latest says that
  `latest` stays, with no warning: the publish job publishes it under its line's tag.
- For a version above `latest`, check-latest finds it not published yet, and says so as a
  warning. The publish job publishes it under `latest` itself, so the warning needs nothing from
  you once it has.

The same holds when you untick the box before the release's publish job has run: the publish job
reads it unticked and publishes under `latest`. If `latest` is not at the version once it is
published, open the run of the `released` event and choose **Re-run all jobs**.

The publish and move-latest jobs share one lock, so two never act on the dist-tags at once. A
later release's publish job publishes under the dist-tag it chooses under the lock: if a higher
version went out while it built, it goes out under its line's tag, not `latest`. GitHub keeps
only one job waiting for the lock: a third cancels the waiting one. If a run's publish or
move-latest job shows as cancelled or failed, open the run and choose **Re-run failed jobs**,
which re-runs cancelled jobs too. After 7 days the tarball is gone: choose **Re-run all jobs**,
which builds it again.

Don't release from a machine while a run of the workflow is in progress: the registry cannot
check that a dist-tag is still what the guard read when it moves it, and the lock only covers the
workflow.

### From a machine

`package.json` keeps `"private": true`, so a plain `npm publish` refuses, even with
`ignore-scripts` in your npm config. Publish with `node scripts/release.mjs` instead, run by
`node` itself in a fresh clone, never through `npm run` or `npx`. It needs Docker, running, and
refuses without it.

Why a fresh clone, with no `npm ci` in it:

- `npm run` and `npm exec` put `node_modules/.bin` first on `PATH`, so a dependency's bin named
  `git`, `docker` or `node` would run in place of the real one, beside your token. The script
  refuses when npm runs it, and when the clone has `node_modules`. It also runs `git`, `docker`
  and `npm` only from `PATH` folders outside any `node_modules`.
- git runs the programs that a clone's own config names: filter drivers, which `git status` and
  `git archive` run, and `core.sshCommand` and credential helpers, which `git fetch` runs. The
  script turns off only fsmonitor and hooks, so a clone you work in, where a tool could have
  written to `.git/config`, is not one to release from.
- Run it from the root of that clone, made with `git clone`, so that its `.git` is a folder of
  its own. Started from any other folder, git would read the repository there, its config and its
  tree, so the script refuses. It also refuses a linked worktree, whose `.git` is a file that
  points at another clone's config, and a copy with no `.git`, inside another repository. It runs
  `git` and `docker` in the clone's root, and git never looks for a repository above it.

Use a second classic token, with the `write:packages` scope, kept apart from your read token, and
set it for the one command:

```bash
git clone git@github.com:dashworthy/ui-react.git ui-react-release
cd ui-react-release
git switch --detach v0.2.0
NODE_AUTH_TOKEN="$(security find-generic-password -s npm-dashworthy-write -w)" node scripts/release.mjs
```

`node scripts/release.mjs` ([`scripts/release.mjs`](scripts/release.mjs)) runs no dependency's
code on your machine:

1. It runs the release guard, then `git archive HEAD` into a temporary folder.
2. It runs `npm ci`, `npm test` and `npm pack` in a throwaway Docker container, from a `node`
   image pinned by its digest, with no token, no capabilities, and no folder of yours but the
   archive's (read-only) and an output folder.
3. On your machine, it checks and rebuilds the tarball as the publish job does, against the
   clone's own `package.json`, `README.md`, `LICENSE.md`, `src/theme.css` and `src/docs.css`,
   reads the registry again, publishes the tarball by its absolute path with `--ignore-scripts`
   and a fresh npm config, and moves the line's tag after a publish under `latest`. git runs with
   no token, and with fsmonitor and hooks turned off.

The guard refuses the release unless:

- the working tree is clean, untracked files included;
- `HEAD` has the tag `v` and `package.json`'s version;
- `HEAD` is on `origin/0.x`'s first-parent line, after the guard fetches `0.x`;
- `--tag` names the dist-tag the guard chooses, from the table above: no `--tag` for `latest`,
  `--tag next` for a pre-release, and the line's tag for any other version, such as
  `node scripts/release.mjs --tag release-0.2`. It reads the registry before the build and again
  just before the publish, with `NODE_AUTH_TOKEN` alone;
- the registry has the package, or you pass `--first-publish` for the first publish:
  `node scripts/release.mjs --first-publish`.

## License

MIT. See [LICENSE.md](LICENSE.md).
