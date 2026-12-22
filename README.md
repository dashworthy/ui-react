# @dashworthy/ui-react

Shared React components for dashworthy apps: the UI primitives, the managed data grid, the
dashboard widgets, the Tailwind theme they are styled with, and the headless hooks that build
filter and sort payloads for the visualizations API.

| Entry | What it holds |
| --- | --- |
| `@dashworthy/ui-react` | UI primitives (Button, Dialog, Sidebar, …), `Toolbar`, `ConfirmToView`, the adapter, `useVisualizationData` |
| `@dashworthy/ui-react/grid` | `ManagedDataGrid` and its saved views, filters and pager |
| `@dashworthy/ui-react/widgets` | `WidgetRenderer` and the metric, chart and data grid widgets |
| `@dashworthy/ui-react/headless` | Headless hooks, operators, payload types and helpers for filter and sort payloads (no UI) |
| `@dashworthy/ui-react/docs` | Components for a documentation site: code blocks, field tables, diagrams, navigation and search |
| `@dashworthy/ui-react/theme.css` | Tailwind v4 theme tokens, light and dark |

## Install

```bash
npm install @dashworthy/ui-react
```

React 19, React DOM 19 and Tailwind CSS 4 are peer dependencies, for every entry. At runtime the
headless entry imports only React.

## Theme

Import the theme after Tailwind in your app's stylesheet:

```css
@import 'tailwindcss';
@import '@dashworthy/ui-react/theme.css';
```

Dark mode follows a `dark` class on an ancestor (usually `<html>`).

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

A `route` is `{ url, method }`, the shape Wayfinder route functions return. In this repository
the Inertia implementation is `resources/js/lib/inertia-ui-adapter.tsx`.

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

### Cells

| Column type | Cell |
| --- | --- |
| `boolean` | Yes or No |
| `chip` | A badge in the value's severity: `meta.severity[value]`, else `meta.default_severity`, else `secondary` |
| `date`, `datetime`, `time` | Formatted, in the adapter's `timezone` for moments |
| any, when null | An em dash |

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

## Headless hooks

`@dashworthy/ui-react/headless` builds the `{ filter_sets, sorts }` payload that the
[`dashworthy/visualizations`](https://github.com/dashworthy/visualizations) data endpoints accept.
It renders nothing and sends nothing: you own the UI and the request. The grid and widgets use
the same hooks and operators.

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
filters.addFilter(setId, { field: 'column_users.name', operator: FilterOperator.Contains, value: 'acme' });
sorts.addSort({ field: 'column_users.created_at', operator: SortOperator.Desc });

const body = { ...filters.toPayload(), ...sorts.toPayload() };
```

A filter set must hold at least one filter before you send it: the API rejects an empty
`filters` array. Pass a fields interface as the hooks' type argument (each schema `field` mapped
to its value type) to have `field` autocomplete and `value` checked per field.

In the source repository, the `building-visualization-queries` skill
(`packages/dashworthy/ui-react/skills/`, not part of the npm package) is the full guide, with the
operator reference.

## Docs

`@dashworthy/ui-react/docs` holds the components of a documentation site. A site writes its pages
as JSX and uses these components for the parts that are more than text: code blocks, field
tables, diagrams, the sidebar, search and the "On this page" list. Each component has stories
under **Docs** in Storybook.

### Colours

The docs components are drawn light, in their own colours from the theme. Set any of them in your
own stylesheet's `:root` to restyle every component, such as the accent for a site's brand:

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
In dark mode the components keep these light colours.

### Links

The docs components never import a router. Give them yours with `DocsRouterProvider`: a link
component that takes `href`, and a `navigate` function. Without a provider, a link is a plain `<a>`
and navigating loads the page.

```tsx
import { DocsRouterProvider } from '@dashworthy/ui-react/docs';
import type { DocsLinkProps } from '@dashworthy/ui-react/docs';
import { Link, useNavigate } from 'react-router';

const RouterLink = ({ href, ...props }: DocsLinkProps) => <Link to={href} {...props} />;

function Docs({ children }: { children: ReactNode }) {
  const navigate = useNavigate();

  return (
    <DocsRouterProvider Link={RouterLink} navigate={(href) => navigate(href)}>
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

### Field tables

`FieldTable` reads a Required column of `yes` or `no`, and a Default column of `none` or `—`, as
text: write those cells as plain strings. Any other default, such as `<code>24h</code>`, shows
under the field. The filter reads each row's text from the page, so a row needs no text of its
own. A row opens another table of the page in place when you give it `nested`: define that
table's rows once, and use them for both.
### Glossary terms

Put `TermCards` around the article, with the glossary and the address of its page. In the
article, `<Term name="gate">gates</Term>` is a bold link to the glossary, and hovering or focusing
it opens the word's card. A word the glossary does not have is bold only.

```tsx
<TermCards terms={glossary} glossary="/docs/getting-started#words-youll-see">
  <article className="prose docs-prose">{page}</article>
</TermCards>
```
### Tutorials

A tutorial page wraps its article in `TutorialProvider` with `progressKey(version, page)`, and
heads each step with `StepHeading`, which has a "Mark as done" button. Read the steps done with
`useProgress(key)` for the "On this page" rail.
### Sidebar

`DocsSidebar` draws each page with a plain page icon. Give pages their own with `icons`, a map
of page slug to an icon component, such as `{ gates: ShieldCheck }` from `lucide-react`.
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

### Code blocks

`CodeBlock` takes `code` and `lang`, or `tabs`. A shell or console block draws as a terminal; any
other is coloured by Shiki, which loads in the browser the first time a block needs it, with one
grammar per language: YAML, JSON, Markdown, TypeScript, TSX, JavaScript, PHP, Python and shell.
Other languages show plain. A reader's tab choice (TypeScript, say) is kept under `docs-tabs` and
shows on every block with that tab.

### Command cards

`CommandCard` reads its `usage` as `--help` writes it and offers a builder for it; the reader's
mode is kept under `docs-command-mode`. The builder checks `<url>` and `<n>` values. Add checks for
your own placeholders with `valueChecks`, such as `{ run: { test: /^r-\d+$/, want: 'a run id' } }`.

### Diagrams

A diagram takes its spec as text in `source`, in the small language that its parser reads, such
as `parseFlow` for a `FlowDiagram`. A spec that does not parse shows as plain text, so a mistake
shows on the page. A host that reads or builds a spec itself passes it as `spec`, and can call the
parser in a test to check each diagram on its pages.

```tsx
<FlowDiagram
  source={`caption: fig. 1 — the life of a run
start -> build [loom start]
build -> review [loom advance]
review -> build [loom advance, loop]
review -> end [the run ends]`}
/>
```

## Develop

```bash
npm install
npm run storybook   # http://127.0.0.1:6006
npm test            # typecheck, tests (every story renders), build, Storybook build
```

Stories live next to their components (`*.stories.tsx`). Storybook supplies a fake adapter
(`.storybook/fake-adapter.ts`); a story sets its server's answers under `parameters.adapter`.
