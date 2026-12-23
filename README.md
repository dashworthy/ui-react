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
| `@dashworthy/ui-react/docs` | Components for a documentation site: links, the figure frame and the terminal window; more come in later slices |
| `@dashworthy/ui-react/docs.css` | The article styles of a documentation site, on Tailwind Typography |
| `@dashworthy/ui-react/theme.css` | Tailwind v4 theme tokens, light and dark |

## Install

The package is private. It is not on the npm registry, and `package.json` sets `"private": true`,
so `npm publish` refuses it. Install it from this repository by branch (`#0.x`) or by tag, and in
no other way:

```bash
npm install github:dashworthy/ui-react#0.x
```

Commit your app's lock file. It pins the exact commit npm installed, so install from it with
`npm ci` everywhere else, CI included.

This repository uses SHA-256 object ids, and npm's git code expects 40-character SHA-1 ids. Do not
install `#pull/<n>` (it fails with `fatal: mismatched algorithms: client sha1; server sha256`), a
branch that is or will be deleted, or a commit hash (`#<64 hex characters>`, which npm only partly
handles).

`npm update` resolves `#0.x` again and moves your lock file to the branch's newest commit. `0.x`
can change and is not a protected branch, and npm runs the package's `prepare` script on your
machine when it installs it. So read ui-react's new commits on `0.x` before you update.

The repository is private, so git on the installing machine needs read access to it (an SSH key or
HTTPS credentials for GitHub). npm clones the branch, installs its dev dependencies and builds
`dist/` through the package's `prepare` script, then records the commit in your lock file.

- **CI.** Your app's CI needs a deploy key or a token that can read this repository. The
  `GITHUB_TOKEN` of another repository cannot. Give it to git through git's own configuration
  (an SSH agent, a credential helper or a `url.<base>.insteadOf` rule). Never put a token in the
  dependency's URL: npm writes that URL into your lock file.
- **Install scripts.** With `npm install --ignore-scripts` or `ignore-scripts=true` in `.npmrc`,
  npm does not run `prepare`, so the package installs with no `dist/` and its entries do not
  resolve.
- **First install.** To build the package, npm also downloads its dev dependencies (TypeScript,
  tsup, Storybook, Vitest and others), so the first install takes longer than a registry install.
  They are not added to your app's dependencies.

React 19.2 or later, React DOM 19.2 or later and Tailwind CSS 4 are peer dependencies, for every
entry: the package uses `useEffectEvent`, which is stable from React 19.2. At runtime the headless
entry imports only React.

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

`@dashworthy/ui-react/docs` holds the components of a documentation site. A site writes its pages
as JSX and uses these components for the parts that are more than text. So far it holds what they
share: links that go through the site's router, the figure frame and the terminal window, and the
article styles in `docs.css`. Code blocks, field tables, diagrams, the sidebar and search come in
later slices. Each component has stories under **Docs** in Storybook.

### Article styles

Import `@dashworthy/ui-react/docs.css` after Tailwind and the theme, and give each article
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
underlined. A class you give an element of the article, such as `mt-0` on a heading, wins over the
article's style.

The article styles skip any element marked `not-prose` and everything in it, and nothing turns
them back on inside it. The docs components that draw themselves, such as the figure frame and the
terminal window, are `not-prose`. A component of yours that holds article text keeps `not-prose`
off its container, resets its own list and padding with utilities, and marks `not-prose` only the
parts that must not get article styles.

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
In dark mode the components keep these light colours, and so does the article text. A site with a
`.dark` theme must paint `bg-docs-page` behind the article, or the dark page background leaves its
text unreadable.

### Links

The docs components never import a router. Give them yours with `DocsRouterProvider`: a link
component that takes `href`, and a `navigate` function. Without a provider, a link is a plain `<a>`
and navigating loads the page. Only web pages are followed: an `http` or `https` URL, a path or a
hash. A link to anything else, such as `javascript:` or `data:`, draws as text that goes nowhere,
and `navigate` ignores it.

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
other docs components.

### Version select

`VersionSelect` shows "Version 0.x" for the version being read, on the server too, and lists
`versions`, each with the URL of the same page in that version, or `null` when it has none. A
version with no URL is listed but cannot be picked. Picking one goes there through the router's
`navigate`, which follows only web pages. The list marks the latest version, and is drawn light.

## Develop

```bash
git clone git@github.com:dashworthy/ui-react.git
cd ui-react
npm ci              # installs from the lock file, then builds dist/ (the prepare script)
npm run storybook   # http://127.0.0.1:6006
npm test            # typecheck, tests (every story renders), build, Storybook build
```

Stories live next to their components (`*.stories.tsx`). Storybook supplies a fake adapter
(`.storybook/fake-adapter.ts`); a story sets its server's answers under `parameters.adapter`.

GitHub Actions runs `npm ci` and `npm test` on Node 22, on Ubuntu and Windows, for every pull
request and every push to `0.x`.

## License

MIT. See [LICENSE.md](LICENSE.md).
