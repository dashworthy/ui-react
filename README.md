# @dashworthy/ui-react

Shared React components for dashworthy apps: the UI primitives, the managed data grid, the
dashboard widgets, the run views, the Tailwind theme they are styled with, and the headless hooks
that build filter and sort payloads for the visualizations API.

| Entry | What it holds |
| --- | --- |
| `@dashworthy/ui-react` | UI primitives (Button, Dialog, Sidebar, Textarea, …), `Toolbar`, `ConfirmToView`, `ReasonDialog`, the adapter, `useVisualizationData` |
| `@dashworthy/ui-react/grid` | `ManagedDataGrid` and its saved views, filters and pager |
| `@dashworthy/ui-react/widgets` | `WidgetRenderer` and the metric, chart and data grid widgets |
| `@dashworthy/ui-react/headless` | Headless hooks, operators, payload types and helpers for filter and sort payloads (no UI) |
| `@dashworthy/ui-react/versions` | `VersionHistory`: numbered versions with who, when and why, a published pointer, publish and roll back |
| `@dashworthy/ui-react/docs` | Components for a documentation site: links, the figure frame and the terminal window; more come in later slices |
| `@dashworthy/ui-react/problems` | `ProblemsList`, and helpers that turn an error bag into problems, problems into line markers, and hidden characters into marks |
| `@dashworthy/ui-react/docs.css` | The article styles of a documentation site, on Tailwind Typography |
| `@dashworthy/ui-react/theme.css` | Tailwind v4 theme tokens, light and dark |
| `@dashworthy/ui-react/run-tree` | `RunTree`, a run as a tree of cards, and the run views' shared types |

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

### Peer dependencies

React 19.2 or later, React DOM 19.2 or later and Tailwind CSS 4 are peer dependencies, for every
entry: the package uses `useEffectEvent`, which is stable from React 19.2. At runtime the headless
entry imports only React.

`@tailwindcss/typography`, a 0.5 release from 0.5.20 (`^0.5.20`), is an optional peer dependency:
only `docs.css` needs it.
If you import `docs.css`, install it in your app (`npm install -D @tailwindcss/typography`). npm
does not install it for you, so an app that does not use the docs styles does not get it.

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

## Docs

`@dashworthy/ui-react/docs` holds the components of a documentation site. A site writes its pages
as JSX and uses these components for the parts that are more than text. So far it holds what they
share: links that go through the site's router, the figure frame and the terminal window, and the
article styles in `docs.css`. Code blocks, field tables, diagrams, the sidebar and search come in
later slices. Each component has stories under **Docs** in Storybook. The hooks that animate the
docs' figures and terminals as they scroll into view serve the docs' own components, which draw
what they give back, so the entry does not export them.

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

## Run views

The run views draw a run (of a workflow, a pipeline, a crew of agents) from generic data, not any
one app's. `./run-tree` and `./run-timeline` are the views built so far. The planned views, each its
own entry taking the same shapes, are `./timeline` (a Gantt), `./lanes`, `./handoff`, `./sequence`,
`./time-split`, `./branch-graph`, `./crew`, `./fleet` and `./inbox`. A view shows only what its data
holds, and shows answer and steering buttons only when the app passes their callbacks.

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
| `handoff` | `RunHandoff?` | The last handoff it was given: `id` (none, or `null`, to tell handoffs apart by `from` and `at`), `from` (the giver's id), `text`, `at`, and the `items` passed on, for the planned handoff view. Give each handoff an `id` or its `at`. |
| `cost`, `tokens` | `number?` | Its own work's; a card with children shows its whole branch's. |
| `context` | `{ used, limit }?` | Its context window, in tokens. |
| `tools` | `string[]?` | The tools it used, by name. |
| `steps` | `RunStep[]?` | Its latest steps, oldest first, for the planned views whose cards unfold them. The run tree does not show them. |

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
  when it is in one, so the tree draws in a shadow root too. A reason dialog opens with focus on
  what it says. Escape closes a dialog and gives focus back to the card's status. When an answer, Stop or Retry
  moves a card on, so the button pressed goes, focus goes back to the card.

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
      from a `*.gyp` file. Every file outside `dist/` must be this checkout's, byte for byte, and its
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
