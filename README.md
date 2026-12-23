# @dashworthy/ui-react

Shared React components for dashworthy apps: the UI primitives, the managed data grid, the
dashboard widgets, a code viewer and a diff view, the Tailwind theme they are styled with, and the
headless hooks that build filter and sort payloads for the visualizations API.

| Entry | What it holds |
| --- | --- |
| `@dashworthy/ui-react` | UI primitives (Button, Dialog, Sidebar, …), `Toolbar`, `ConfirmToView`, the adapter, `useVisualizationData` |
| `@dashworthy/ui-react/grid` | `ManagedDataGrid` and its saved views, filters and pager |
| `@dashworthy/ui-react/widgets` | `WidgetRenderer` and the metric, chart and data grid widgets |
| `@dashworthy/ui-react/headless` | Headless hooks, operators, payload types and helpers for filter and sort payloads (no UI) |
| `@dashworthy/ui-react/code` | `CodeView`, read-only code with line numbers, YAML colours, copy, wrap, highlighted lines and markers; the YAML tokenizer |
| `@dashworthy/ui-react/diff` | `DiffView`, two versions of a text, unified or side by side; the line and word diff |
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

## Code

`CodeView` (from `@dashworthy/ui-react/code`) shows code read-only, with line numbers and a Copy
button. Give it a `language` to colour the code; without one, it is plain text.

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
  tries the browser's copy command, from an off-screen box that holds the real code. When that
  fails too, a read-only box below the warning holds the raw code, selected, to copy by hand. It
  says that it holds any hidden characters as they are. It shows each line break as a new line (a
  textarea shows CR and CRLF as LF), but copying from it gives the real code, line breaks included.
- Selecting the code by hand copies what the view draws, not the real code: the line numbers,
  markers and messages are left out, and so are the hidden characters the markers stand for (and
  the spaces a ⟨300 spaces⟩ marker counts). Line breaks come out as LF. To copy the real code, use
  Copy.
- `wrapToggle` shows a Wrap lines toggle, and `defaultWrap` starts wrapped.
- The view fills the height its `className` gives it, and scrolls inside.

The only language is `yaml`. `tokenizeYaml(text)` gives one list of tokens per line (keys, strings,
numbers, booleans, null, comments, anchors, aliases, tags, block scalars and punctuation). It
colours; it never parses or checks the YAML, so invalid YAML still shows, coloured as well as it
can be. It reads any text in time linear in its length, and joining a line's tokens gives the line
back.

### Hidden characters

Both views draw each character that is invisible or that controls the text as a small labelled
marker, such as ⟨U+202E⟩, instead of the character itself. That is every Unicode default-ignorable
code point (zero-width characters, bidirectional controls such as U+202E, which shows the text after
it backwards, variation selectors and tag characters), every control character (such as NUL), the
line and paragraph separators, and the interlinear annotation characters. So is every space other
than the plain space (U+0020), such as the no-break space (U+00A0) or the ideographic space
(U+3000), and the Braille pattern blank (U+2800): each looks like a space, but YAML and a shell do
not read it as one, so a `#` after it does not start a comment. Tab, LF and CRLF are not marked.
Such a character can make a changed line read as something else. A warning above the view says the
text has them, and Copy still copies the real text.

- Each marker names its character in a title and to screen readers. A character with no name is
  named by its code point.
- A run of one character is one marker with a count, such as ⟨U+200B ×40⟩. A line shows at most 20
  markers, then one that counts the rest.
- A view draws at most 2,000 markers, so a text full of hidden characters can't stall the page.
  From the first line that would take it past them, each line with hidden characters (or long runs
  of spaces) gets one marker that counts them, such as ⟨21 hidden⟩, and the warning says how many
  hidden characters those lines hold. A diff counts an unchanged line twice, as side by side draws
  it on both sides.
- A run of tag characters is one marker that shows how many there are and the first 60 characters
  they spell, such as ⟨tags (114) “…”⟩. It is a button: it opens a popover with the whole text, drawn
  only while it is open. Its title and screen-reader text hold the first 200 characters, then how
  many more. A run of tag characters always gets its own marker, even past a line's 20 (but not past
  the view's 2,000).
- A lone CR breaks the line, as YAML reads it, and is marked at the end of the line it ends.
- A run of 40 or more spaces inside a line (after a character that is not a space, and before one)
  is drawn as one marker, such as ⟨300 spaces⟩, so the text after it stays in view, in `CodeView`
  and in both diff layouts. It always gets its own marker, even past a line's 20 (but not past the
  view's 2,000), and it does not set off the warning. Indentation and trailing spaces are drawn as they are.
- A variation selector inside an emoji, and a zero width joiner between two emoji (as in a family
  emoji), is left as it is and does not set off the warning: there it has a visible job. So is a
  zero width joiner or non-joiner between two letters of one script that joins or forms conjuncts
  with them: Arabic, Syriac, N'Ko, Mongolian, Devanagari, Bengali, Gurmukhi, Gujarati, Oriya,
  Tamil, Telugu, Kannada, Malayalam, Sinhala, Myanmar or Khmer. Anywhere else, such as inside a
  Latin, Greek or Cyrillic word or next to a digit or punctuation, it is marked, so a key with a
  non-joiner inside it does not look like `requires_approval`.
- The `label`, `oldLabel` and `newLabel` props and marker messages are drawn with markers too.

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

`diffLines(oldText, newText)` is the diff the view draws, for use without it. It uses Myers'
algorithm on lines in linear space; `diffWords` does the same on words inside a changed line, and
`markChangedWords(lines)` marks the words of every changed pair in a diff, as the view does.

Each has a limit on its cost, so a huge rewrite can't stall the page, and says when it reached it:

- A line diff searches for the fewest changes for at most 5 million steps, about 50 ms on an idle
  machine (`diffLines(oldText, newText, { maxSteps })` sets another limit; one that is not a number
  at or above zero, such as `NaN`, means the default). Past that, it anchors on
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
