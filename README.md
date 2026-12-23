# @dashworthy/ui-react

Shared React components for dashworthy apps: the UI primitives, the managed data grid, the
dashboard widgets, the run views, the Tailwind theme they are styled with, and the headless hooks
that build filter and sort payloads for the visualizations API.

| Entry | What it holds |
| --- | --- |
| `@dashworthy/ui-react` | UI primitives (Button, Dialog, Sidebar, …), `Toolbar`, `ConfirmToView`, the adapter, `useVisualizationData` |
| `@dashworthy/ui-react/grid` | `ManagedDataGrid` and its saved views, filters and pager |
| `@dashworthy/ui-react/widgets` | `WidgetRenderer` and the metric, chart and data grid widgets |
| `@dashworthy/ui-react/headless` | Headless hooks, operators, payload types and helpers for filter and sort payloads (no UI) |
| `@dashworthy/ui-react/run-tree` | `RunTree`, a run as a tree of cards, and the run views' shared types |
| `@dashworthy/ui-react/theme.css` | Tailwind v4 theme tokens, light and dark |

## Install

The package is private. It is not on the npm registry, and `package.json` sets `"private": true`,
so `npm publish` refuses it. Install it from this repository's `0.x` branch:

```bash
npm install github:dashworthy/ui-react#0.x
```

The repository is private, so git on the installing machine needs read access to it (an SSH key or
HTTPS credentials for GitHub). npm clones the branch, installs its dev dependencies and builds
`dist/` through the package's `prepare` script, then records the commit in your lock file.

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
It renders nothing and sends nothing: you own the UI, and you send the body with
`useVisualizationData` from the main entry, which posts through the adapter. The grid and widgets
use the same hooks and operators; reach for the hooks only when they do not fit.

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

## Run views

The run views draw a run (of a workflow, a pipeline, a crew of agents) from generic data, not any
one app's. `./run-tree` and the `./handoff` relay are built so far. The planned views, each its own
entry taking the same shapes, are `./timeline` (a Gantt), `./lanes`, `./sequence`, `./time-split`,
`./branch-graph`, `./crew`, `./fleet` and `./inbox`. A view shows only what its data holds, and
shows answer and steering buttons only when the app passes their callbacks.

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
| `handoff` | `RunHandoff?` | The last handoff it was given: `id` (none, or `null`, to tell handoffs apart by `from`, `at` and `text`), `from` (the giver's id), `text`, `at`, and the `items` passed on, for `./handoff`. |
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
| `onAnswer` | Shows Approve and Reject in a needs-person card's dialog. |
| `onSteer` | Shows Stop on a live card and Retry on a failed or stopped one, and Retry in a failed card's dialog. |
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
  button takes the colour and the icon of the most urgent status it hides. A card 64 levels under
  the root, or deeper, starts folded, its button saying how many more are nested, and opens one
  level at a time: React commits nested elements by recursion, so a chain drawn open overflows
  the stack a few hundred levels down (past about 500 in Chromium).
- **Reasons.** A card's status opens its reason in a dialog when it has one: why it failed or
  stopped, what it waits on, or what it asks a person. A failed or needs-person card opens it even
  without one when the app can retry or answer it. Approve, Reject and Retry show there only with
  their callbacks.
- **Handoffs.** When a node is given a new handoff, the connectors from its giver to it light up
  for a moment, and a screen reader hears who handed what to whom: the first three that arrive
  together, each cut to 200 characters, and how many more. Handoffs already there when the tree
  first draws do not light.
- **Text from the data.** Names, captions, activities, handoffs, tools and reasons are each
  isolated (`dir="auto"` with `unicode-bidi: isolate`), so a right-to-left override in one does
  not reorder the words after it, and the bidirectional controls are left out of tooltips and
  labels.
- **Server rendering.** A server's clock and zone are not the viewer's. Without `now`, a live card
  draws no running time, and a time's tooltip is written in `timeZone`, or UTC without one, until
  the page has hydrated; then the browser fills them in, on the viewer's clock and in the
  viewer's zone. Pass `now` to draw live times on the server too, but the tree then keeps to that
  clock and does not tick, so pass a moving one.
- **Keyboard.** The tree is one Tab stop, as the WAI-ARIA tree pattern has it: Tab lands on the
  card last focused (at first the selected card, or the run), Tab again reaches that card's own
  buttons and then leaves the tree, and Shift+Tab comes back to the same card. On a card, Down
  and Up move through the cards shown, Right unfolds a branch or goes into it, Left folds it or
  goes to the parent, Home and End go to the first and last card, and Enter or Space selects. The
  focused card, and a focused fold or status button, has an outline of its own, apart from the
  selected card's ring.
  Escape closes a dialog and gives focus back to the card's status. When an answer, Stop or Retry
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
    // A stage visit, with the handoff the stage before it gave.
    { id: 'edit/1', name: 'Edit', caption: 'stage', status: 'done', visit: 1,
      start: '2026-12-22T14:00:00Z', end: '2026-12-22T14:02:10Z',
      handoff: { from: 'draft/1', text: 'A first draft, ready to edit' } },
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
`stopped`, and a loop-back's second visit of a stage is a new node with `visit: 2`. Leave out
`cost`, `tokens` and `context` if your runs do not record them. Map again whenever the run
changes and pass the new tree; the tree keeps what is folded and selected by id. A run with
another root id is another run: it starts with its own `defaultFolded`, nothing selected, and the
Tab stop on its root.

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
| `now` | The app's clock, such as its server's time. Without it, the viewer's clock. See server rendering below. |
| `timeZone` | The zone the times of steps and handoffs are shown in; pass the adapter's `timezone`. A moment with no offset is read as UTC whatever it is. A step's time dates its start and end in its tooltip when they fall on different days there. |
| `formatCost` | How a cost is written; US dollars by default. |
| `label` | The relay's accessible name; `Handoffs` by default. |

- **Where a handoff sits.** Right after the step that gave it, wherever it went, so the relay
  reads from left to right; one from outside the relay sits right before the step it went to.
  Those that name no step of the relay go in one "Unknown step" column at the end. Its card names
  both ends it knows. "No steps yet" shows only when there are no steps and no handoffs.
- **Items.** A card shows the first five items of each kind and the rest on request, with focus
  on the first item the button shows. A bar over the relay counts its steps, its handoffs, the
  items passed on and those lost.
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
- **Text from the data.** Step names, captions and activities, what a handoff said and its items
  are each isolated (`dir="auto"` with `unicode-bidi: isolate`), so a right-to-left override in one
  does not reorder the words after it, and the bidirectional controls are left out of tooltips,
  labels and what a screen reader hears.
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
