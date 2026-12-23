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
| `@dashworthy/ui-react/theme.css` | Tailwind v4 theme tokens, light and dark |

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
- [ ] After the first publish, check on the package's page that it is private. Then, under
  **Package settings › Manage Actions access**, give each app's repository the **Read** role.

### From GitHub

1. Set the new version in `package.json` (`npm version minor --no-git-tag-version`) in a pull
   request, and merge it into `0.x`.
2. On GitHub, publish a release from `0.x` with the tag `v` and the version, such as `v0.2.0`.
   For a pre-release, also tick **Set as a pre-release**. The tag must be on `0.x`'s own line:
   the merge commit of the pull request, or a commit made on `0.x`, not a commit from inside a
   merged branch.

The `publish` workflow then runs two jobs, one at a time across all releases:

1. **build**, whose token can only read packages:
   1. reads the registry's latest version, in the one step with the token, before any
      dependency's code runs;
   2. runs `npm ci` and `npm test`, with no token;
   3. runs the release guard, [`scripts/release-guard.mjs`](scripts/release-guard.mjs), with no
      token. It refuses a release whose tag is not `v` and `package.json`'s version, a commit off
      `origin/0.x`'s first-parent line, or a working tree that the install or the tests changed,
      and chooses the dist-tag;
   4. packs the package with `npm pack`, with no token, and lifts `"private"` in the packed
      `package.json` alone;
2. **publish**, whose token can write packages, with no checkout, no `npm ci` and no build:
   1. checks that the release scripts it got from the build are the ones the build checked out;
   2. reads the registry's latest version again, and refuses if the build's dist-tag is no longer
      the right one;
   3. publishes the tarball with `npm publish <tarball> --ignore-scripts --tag <dist-tag>`. npm
      runs no package script when it publishes a tarball, so npm alone runs with the token.

| Release | Dist-tag | Install it with |
| --- | --- | --- |
| A version with a pre-release part, such as `0.2.0-next.1`, or a release marked as a pre-release | `next` | `npm install @dashworthy/ui-react@next` |
| A version above the registry's `latest` | `latest` | `npm install @dashworthy/ui-react` |
| Any other version, such as a fix to an older line | `release-<major>`, such as `release-0` | `npm install @dashworthy/ui-react@release-0` |

So `latest` never moves back to an older version.

When you untick **Set as a pre-release** on a published release, GitHub sends `released`, and the
workflow's **move-latest** job moves `latest` to that version if it is published and above
`latest`. It installs and builds nothing.

GitHub keeps one run of the workflow waiting while another runs. A third release cancels the
waiting run: re-run it from the Actions tab.

### From a machine

`package.json` keeps `"private": true`, so a plain `npm publish` refuses, even with
`ignore-scripts` in your npm config. Publish with `npm run release` instead.

Use a second classic token, with the `write:packages` scope, kept apart from your read token, and
set it for the one command:

```bash
git fetch origin --tags
git switch --detach v0.2.0
NODE_AUTH_TOKEN="$(security find-generic-password -s npm-dashworthy-write -w)" npm run release
```

`npm run release` ([`scripts/release.mjs`](scripts/release.mjs)) runs the release guard, then
`npm ci`, `npm test` and `npm pack` with the token taken out of their environment, so no
dependency's code runs with it. It lifts `"private"` in the packed copy alone, reads the
registry's latest version again, and publishes the tarball with `--ignore-scripts`. The guard
refuses the release unless:

- the working tree is clean, untracked files included, before the install and after the tests;
- `HEAD` has the tag `v` and `package.json`'s version;
- `HEAD` is on `origin/0.x`'s first-parent line, after the guard runs `git fetch origin 0.x`;
- a pre-release version goes out under a dist-tag other than `latest`: release it with
  `npm run release --tag next`;
- a version released under `latest` is above the registry's `latest`, both before the install
  and just before the publish. Release any other version with `--tag release-<major>`, such as
  `npm run release --tag release-0`. The guard reads the registry with `NODE_AUTH_TOKEN` alone.

## License

MIT. See [LICENSE.md](LICENSE.md).
