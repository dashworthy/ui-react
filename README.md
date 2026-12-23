# @dashworthy/ui-react

Shared React components for dashworthy apps: the UI primitives, the managed data grid, the
dashboard widgets, the Tailwind theme they are styled with, and the headless hooks that build
filter and sort payloads for the visualizations API.

| Entry | What it holds |
| --- | --- |
| `@dashworthy/ui-react` | UI primitives (Button, Dialog, Sidebar, Textarea, …), `Toolbar`, `ConfirmToView`, `ReasonDialog`, the adapter, `useVisualizationData` |
| `@dashworthy/ui-react/grid` | `ManagedDataGrid` and its saved views, filters and pager |
| `@dashworthy/ui-react/widgets` | `WidgetRenderer` and the metric, chart and data grid widgets |
| `@dashworthy/ui-react/headless` | Headless hooks, operators, payload types and helpers for filter and sort payloads (no UI) |
| `@dashworthy/ui-react/versions` | `VersionHistory`: numbered versions with who, when and why, a published pointer, publish and roll back |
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
- `title`, `confirmLabel`, `cancelLabel`, `reasonLabel` and `placeholder` set its words.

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
