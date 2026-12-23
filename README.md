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
