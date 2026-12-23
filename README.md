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
| `@dashworthy/ui-react/problems` | `ProblemsList`, and helpers that turn an error bag into problems and problems into line markers |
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
  problem per message, in the bag's order. Your `resolve(path)` answers
  `{ target, field?, line?, severity? }` for each path, and `null` for a path it does not know:
  that error is kept, about the whole, never dropped. Severity is `error` unless `resolve` says
  otherwise. The walk's rules:
  - A named error bag is walked into dotted paths: `{ createFlow: { name: '…' } }` gives
    `createFlow.name`. So is an object in an array, with its index as a segment:
    `{ stages: [{ name: '…' }] }` gives `stages.0.name`. Each message in an array is a problem at
    the array's own path.
  - Only messages that are text, and not empty, are kept.
  - The bag is walked 32 levels deep. The messages deeper than that are counted in one problem
    about the whole: `3 more errors are nested too deep to show.`
  - A bag that gives no problem, but holds a value that is not a message (a number, an empty
    string, a date), gives one problem about the whole: `The server refused this, with errors that
    cannot be shown.` So a refused save never says No problems. A bag that holds only `null`,
    `undefined` and empty objects or arrays gives none.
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
  turn a message round or pass for another. A joiner that shapes the text is left alone, unmarked:
  - a ZWJ or ZWNJ between two letters of one joining script (Arabic, Syriac, N'Ko, Mongolian,
    Devanagari, Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam, Sinhala,
    Myanmar or Khmer), as in the Persian `می‌خواهم` or the Sinhala `ශ්‍රී`, but never one next to
    Latin, Greek, Cyrillic, a digit or punctuation;
  - a ZWJ between two emoji, as in 👩‍💻, and a VS16 in an emoji or a keycap;
  - a Malayalam ZWJ after a virama at the end of a word, and a ZWNJ after an Arabic letter with a
    haraka, before another Arabic letter.

  A budget keeps each piece short, whatever it holds. A run of one character is one mark with a
  count, `⟨U+200B ×100,000⟩`. At most 20 marks are drawn in a piece; where the next would be, one
  mark counts the rest, `⟨5 more hidden⟩`. Each piece is cut to 500 characters, ending in `…`,
  never inside a mark or a character. `markHiddenCharacters(text)` does all this, for your own text.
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
