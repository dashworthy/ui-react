import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { decodeHTML } from 'entities';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { SAMPLE_LONG_NAME, SAMPLE_PEOPLE } from './sample-people';

/*
 * What this scan catches: personal data written as literal text, in string, template and regex literals, JSX text and
 * data files. Literals joined with `+`, `${'…'}`, `{' '}` or `[…].join(…)` are read as one text, and so is a same-file
 * `const` bound to literal text where such a join names it. In a table of row tuples, the two words each row starts with
 * are read as a name. In comments, quoted text and `@author` lines are read. HTML entities are decoded, and format
 * characters such as a zero-width space are dropped, before each check. Outside a comment, a link fails unless its host
 * is this machine, a reserved example domain or one LINK_HOSTS lists; an image fails at any host but this machine.
 *
 * What this does not catch. Code review is the guard for each of these:
 * - names built at run time from values in other files, or from variables that are not same-file `const` literals:
 *   only running the code shows them;
 * - name parts in an array that is not a table of rows of one shape: pairing every two neighbouring words in an array
 *   read 41 pairs of months, weekdays, roles and tabs on this branch as names;
 * - values fetched or read at run time: they are not in the tree;
 * - text inside a binary file: a raster image is judged by its path alone, and any other binary file fails the "reads
 *   every file" check rather than being read;
 * - encodings beyond HTML entities and the string escapes the TypeScript and JSON parsers read: a CSS escape,
 *   percent-encoding, base64, an escape in a regex literal or a look-alike letter hides a value;
 * - text joined across child JSX elements, as in `<b>First</b> Last`: joining it read 31 runs of button and cell
 *   labels on this branch as names;
 * - names in all capitals: an all-caps word reads the same as an acronym or a constant;
 * - "Last, First": a comma between two capitalised words is how a list or a label is written;
 * - a name as the local part of an address at a reserved domain: the address reaches no one, and a local part has no
 *   capitals or spaces to tell a name by;
 * - names in the prose of comments: checking it flagged 24 runs in 20 files on this branch, each a product's or
 *   control's name, alone or after a sentence's first word, or a city in a time zone. Quoted text and `@author` lines
 *   in comments are checked, and so are the emails and images there.
 */

// The files are those git lists under src and .storybook (git ls-files -co --exclude-standard): tracked, and untracked
// but not ignored. So a file not yet added is scanned, while an editor's swap or lock file, a .DS_Store and anything else
// that .gitignore or a developer's own excludes name is left out. A listed path that is not a file, as a deleted file or
// a link to nothing is, is not read. This file skips itself, as its fixtures are invented and each would fail: the scan
// reads every story, and every test file under src and .storybook except this one. Storybook loads every
// ../src/**/*.stories.@(ts|tsx) (.storybook/main.ts). scripts/ and .github/ hold release tooling, and fall outside the
// scan.
// The path is taken from import.meta.url as a string: under jsdom, new URL('.', import.meta.url) resolves to an http URL.
const SRC = dirname(fileURLToPath(import.meta.url));

/** The first 8 bytes of a .DS_Store that Finder wrote: its version, 1, then "Bud1". */
const FINDER_HEADER = Buffer.from([0x00, 0x00, 0x00, 0x01, 0x42, 0x75, 0x64, 0x31]);

/**
 * Every file git lists under a folder, tracked or untracked but not ignored, as a path from it with / between parts. A
 * path that is not a file on disk is left out, and so is a .DS_Store that starts with Finder's header: Finder's folder
 * metadata is never sample data, but any other file of that name, as a force-added photo, is read. If git cannot list
 * the files, this throws, so that the scan fails rather than read nothing.
 */
function filesUnder(root: string): string[] {
    let listed: string;

    try {
        listed = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
        throw new Error(`The scan lists its files with git ls-files, which failed in ${root}: ${error instanceof Error ? error.message : String(error)}`);
    }

    return [...new Set(listed.split('\0').filter(Boolean))].filter((path) => {
        const file = join(root, path);

        if (statSync(file, { throwIfNoEntry: false })?.isFile() !== true) {
            return false;
        }

        return basename(path) !== '.DS_Store' || !readFileSync(file).subarray(0, FINDER_HEADER.length).equals(FINDER_HEADER);
    });
}

/** This file, which the scan skips. */
const SELF = `./${basename(fileURLToPath(import.meta.url))}`;

/** Every file git lists under src and .storybook but this one, as a path from this folder. */
const onDisk = [
    ...filesUnder(SRC).map((path) => `./${path}`),
    ...filesUnder(join(SRC, '../.storybook')).map((path) => `../.storybook/${path}`),
].filter((path) => path !== SELF);

/** A raster image file. */
const RASTER = /\.(?:png|jpe?g|gif|webp|avif)$/i;

/** A file the checks read as text: TypeScript or JavaScript, data files, stylesheets, markup and docs. */
const TEXT = /\.(?:[cm]?[jt]sx?|json|css|svg|html|mdx?)$/i;

/** Every file the checks read, with its source. A raster image's source is empty: only its path is checked. */
const scanned: Record<string, string> = Object.fromEntries(
    onDisk
        .filter((path) => TEXT.test(path) || RASTER.test(path))
        .map((path) => [path, RASTER.test(path) ? '' : readFileSync(join(SRC, path), 'utf8')]),
);

/** The paths the checks read that match a pattern. */
const scannedLike = (pattern: RegExp) => Object.keys(scanned).filter((path) => pattern.test(path));

/** A prefix of a capitalised word: Mc, Mac, De, Di, Da, Du, La, Le, Van, Von, Fitz, or a capital and an apostrophe. */
const PREFIX = String.raw`(?:Mc|Mac|De|Di|Da|Du|La|Le|Van|Von|Fitz|\p{Lu}['’])?`;

/** A capitalised word, accented letters included, with a prefix and hyphens. */
const WORD = String.raw`${PREFIX}\p{Lu}[\p{Ll}\p{M}]+(?:-${PREFIX}\p{Lu}[\p{Ll}\p{M}]+)*(?![\p{L}\p{M}])`;

/** Whitespace inside a name in a document, holding at most one line break: a blank line ends a paragraph, and a run. */
const DOCUMENT_SPACE = String.raw`(?:[^\S\n]+|[^\S\n]*\n[^\S\n]*)`;

/** Whitespace inside a name in a script: any, as JSX shows a blank line in its text, and a browser one in a string, as one space. */
const SCRIPT_SPACE = String.raw`\s+`;

/**
 * Two or more capitalised words in a row, shaped like a full name, with this whitespace between them, and middle
 * initials or lower-case particles. It may follow an opening quote, but not a letter, a hyphen or a word's own apostrophe.
 */
const fullName = (space: string) =>
    new RegExp(
        String.raw`(?<![\p{L}\p{M}-])(?<![\p{L}\p{M}]['’])${WORD}(?:${space}(?:(?:\p{Lu}\.|de|da|di|van|von|der|den|la|le|du|bin|al)${space})*${WORD})+`,
        'gu',
    );

/** A full name in a script. */
const SCRIPT_NAME = fullName(SCRIPT_SPACE);

/** A full name in any other file. */
const DOCUMENT_NAME = fullName(DOCUMENT_SPACE);

/** A lone capitalised word, as each part of the name a row tuple starts with is. */
const LONE_WORD = new RegExp(String.raw`^${WORD}$`, 'u');

/** The keys of an object's fields that may hold a full name split in two, as a first and a last part. */
const NAME_PARTS: Array<[RegExp, RegExp]> = [
    [/^first_?name$/i, /^last_?name$/i],
    [/^given_?name$/i, /^family_?name$/i],
    [/^first$/i, /^last$/i],
];

/**
 * UI labels shaped like a full name, each with every file that uses it. Add one here only when it is not a person's
 * name. A label passes only as a whole run of capitalised words, so a name next to one is still flagged.
 */
const LABELS = [
    // Stories, and the tests of the same components
    'Sample User', // avatar.stories.tsx and dialog.stories.tsx: the sample user's alt text and name
    'My Account', // dropdown-menu.stories.tsx: a menu label
    // filter-sort-builder.stories.tsx, managed-data-grid.stories.tsx, filter-sort-builder.test.tsx,
    // floating-filter-sidebar.test.tsx, managed-data-grid.advanced.test.tsx, managed-data-grid.refetch.test.tsx,
    // chart-widget.test.tsx, datagrid-widget.test.tsx, widgets/index.test.tsx, datagrid-views.test.ts,
    // filter-set-ownership.test.ts, filter-sort-draft.test.ts, saved-state.test.ts and chart-days.test.ts: a date column's header
    'Created At',
    'Filter Email', // grid-table.stories.tsx, grid-table.test.tsx: a column's filter button
    // Tests only
    'Updated At', // floating-filter-sidebar.test.tsx, datagrid-views.test.ts, saved-state.test.ts: a date column's header and its filter's field
    'Clear Created At', // floating-filter-sidebar.test.tsx: a filter's clear button
    'Clear Updated At', // floating-filter-sidebar.test.tsx: a filter's clear button
    'Accepted At', // chart-days.test.ts: a date range's field
    'Filter Name', // column-filter.test.tsx, managed-data-grid.advanced.test.tsx: a column's filter button
    'Filter Role', // managed-data-grid.advanced.test.tsx: a column's filter button
    'Filter Status', // managed-data-grid.quick-filter.test.tsx: a column's filter button
    'Remove Name', // filter-sort-builder.test.tsx: a sort's remove button
    'Move Logins', // filter-sort-builder.test.tsx: a sort's move button
    'Match Any', // filter-set-editor.test.tsx: a filter set's match option
    'Is Verified', // datagrid-views.test.ts: a boolean column's header
    'Server Error', // managed-data-grid.test.tsx: a failed request's message
    'Signups Over Time', // chart-widget.test.tsx: a chart's name
    'New Signups', // chart-widget.test.tsx, chart-config-key.test.ts: a dataset's header
    'Free Tier', // chart-widget.test.tsx: a chart label
    'Monthly Active', // chart-config-key.test.ts: a dataset's header
    'My Tenants', // datagrid-widget.test.tsx: a widget's name
    'Total Tenants', // metric-widget.test.tsx: a widget's name
    'Tenant Count', // metric-widget.test.tsx: a widget's name
    'Mon Monday', // cell-format.test.ts: a formatted date's weekday tokens
    // problems-list.test.tsx, and problems-list.tsx's comment (Error Stage only): the accessible names and list names of the
    // problems list's rows, each a severity and a place such as a stage, a route, an edge or a field
    'Error Stage',
    'Error Route',
    'Error Name',
    'Error Edge Start',
    'Warning Stage',
    'Node Start',
    'Edge Start',
    // components/docs/steps.stories.tsx, once STOP_WORDS drops its leading "For": a product name
    'Claude Code',
    // components/code/code-view.stories.tsx: Vitest's summary label, in the test run the PlainText story shows
    'Test Files',
    // components/grid/grid-table.compiler.test.ts: the compiler its tests are about
    'React Compiler',
    // The run tree's labels, each the tree's own word and a sample stage's name, or a sample region and month
    'Fold Draft', // run-tree.test.tsx, run-tree-renders.test.tsx: a fold button's name
    'Unfold Draft', // run-tree.test.tsx: a fold button's name
    'Fold Verify', // run-tree.test.tsx, run-tree.stories.tsx: a fold button's name
    'Unfold Verify', // run-tree.test.tsx, run-tree.stories.tsx: a fold button's name
    'Fold Release', // run-tree.test.tsx: a fold button's name
    'Unfold Build', // run-tree.test.tsx: a fold button's name
    'Stop Sign', // run-tree.test.tsx: the Stop button of a stage named Sign-off
    'From Dec', // run-tree.test.tsx: a time's title, from a date in December
    'North America', // run-fixtures.ts: a region in a sample gate's question
    // The lanes' labels, each the lanes' own word and a sample stage's name
    'Approve Sign', // lanes.test.tsx, lanes.stories.tsx, run-timeline.test.tsx, run-timeline-gates.test.tsx: the Approve button of a stage named Sign-off
    'Approving Sign', // lanes.stories.tsx: that button once pressed
    'Reject Sign', // lanes.test.tsx, run-timeline.test.tsx, run-timeline-gates.test.tsx: the Reject button of a stage named Sign-off
    // The handoff relay's labels, each the relay's own word and a sample step's name
    'Retry Collect', // handoff-relay.test.tsx: the Retry button of a step named Collect
    'Retry Publish', // handoff-relay.test.tsx: the Retry button of a step named Publish
    'Retry Draft', // handoff-relay.test.tsx, run-timeline.test.tsx: the Retry button of a step named Draft
    'Retry Agent', // handoff-relay.test.tsx: the Retry button of a step named Agent
    'Retry Build', // handoff-relay.test.tsx: the Retry button of a step named Build
    'Retrying Build', // handoff-relay.test.tsx: that button while its retry waits
    // The sequence diagram's labels, each the diagram's own word and a sample message's text
    'Retry Run', // sequence-diagram.test.tsx: the Retry button of a message reading "Run checks"
    'Approve Approve', // sequence-diagram.test.tsx: the Approve button of a message reading "Approve the plan?"
    'Reject Approve', // sequence-diagram.test.tsx: the Reject button of a message reading "Approve the plan?"
    // The timeline's labels, each the timeline's own word and a sample stage's name, or a time zone's city
    'Collapse Draft', // timeline.test.tsx: the button that folds the rows of a group named Draft
    'Expand Draft', // timeline.test.tsx: that button once folded
    'Expand Verify', // timeline.test.tsx: the button that opens the rows of a group named Verify
    'New York', // timeline-scale.test.ts: a time zone's city, in a note on its clocks
    'Lord Howe', // timeline-scale.test.ts: a time zone's city, in a note on its clocks
    // The run timeline's labels, each a button's word and a sample step's name, or a sample HTTP status ('Approve Sign',
    // 'Reject Sign' and 'Retry Draft' are above)
    'Approve Deploy', // run-timeline-gates.test.tsx: a gate's Approve on a step named Deploy
    'Reject Deploy', // run-timeline-gates.test.tsx: a gate's Reject on a step named Deploy
    'Approve Staging', // run-timeline-gates.test.tsx: a gate's Approve on a step named Staging
    'Approve Production', // run-timeline-gates.test.tsx: a gate's Approve on a step named Production
    'Approve Ship', // run-timeline.test.tsx, run-timeline-gates.test.tsx: a gate's Approve on a step named Ship
    'Approve Late', // run-timeline-gates.test.tsx: a gate's Approve on a step named Late
    'Approve Gate', // run-timeline-gates.test.tsx: a gate's Approve on a step named Gate
    'Bad Gateway', // run-timeline.stories.tsx: the HTTP status in a sample load error
    // The inbox's labels, each the inbox's own word and a sample run's name
    'Approve Ship', // inbox.test.tsx, inbox.stories.tsx: the Approve button of a run named "Ship 4.2 to staging"
    'Approving Ship', // inbox.test.tsx, inbox.stories.tsx: that button once pressed
    'Reject Ship', // inbox.test.tsx: the Reject button of that run
    'Retry Migrate', // inbox.test.tsx, inbox.stories.tsx: the Retry button of a run named "Migrate the billing tables"
    'Retrying Migrate', // inbox.test.tsx, inbox.stories.tsx: that button while its retry waits
    'Stopping Release', // inbox.test.tsx: the Stop button of a run named "Release notes for 4.2", once pressed
    // The crew's labels, each the crew's own word and a sample member's name
    'Retry Chart', // crew.test.tsx: the Retry button of a member named Chart
    'Retrying Chart', // crew.test.tsx: that button while its retry waits
    // Stylesheets
    'Instrument Sans', // theme.css: a font family
    'Apple Color Emoji', // theme.css: a font family
    'Noto Color Emoji', // theme.css: a font family
];

/**
 * English function words and common docs imperative verbs that are not given names. A capitalised match loses its
 * leading words in this set before it is judged, so "Install Loom" is "Loom", and one word is no full name. Never add a
 * word that is also a given name, as Will, Mark, Grace, Rose, Bill or May, or An, My or Go.
 */
const STOP_WORDS = new Set([
    ...['The', 'A', 'Your', 'Our', 'This', 'That', 'These', 'Each', 'Every', 'All', 'No'],
    ...['For', 'From', 'With', 'To', 'Of', 'In', 'On', 'At', 'By', 'About', 'Into', 'And', 'Or', 'If', 'When', 'How', 'What', 'Why', 'Where'],
    ...['Install', 'Run', 'Get', 'Set', 'Add', 'Use', 'Open', 'Show', 'Create', 'Delete', 'Remove', 'Start', 'Stop', 'Read', 'Write'],
    ...['Build', 'Check', 'Make', 'Try', 'See', 'Learn', 'Configure', 'Update'],
]);

/** A name match without its leading STOP_WORDS, or nothing where fewer than two words are left. */
const withoutStopWords = (name: string) => {
    const words = name.split(' ');
    const first = words.findIndex((word) => !STOP_WORDS.has(word));
    const rest = first === -1 ? [] : words.slice(first);

    return rest.length >= 2 ? [rest.join(' ')] : [];
};

/** The initials every avatar fallback in a story shows: Sample User's. */
const SAMPLE_INITIALS = ['SU'];

/** The alt text every avatar image in a story has. */
const SAMPLE_ALT = 'Sample User';

/**
 * Raster images that may sit under src or .storybook, each with a comment saying what it is. Never a photo of a
 * person: draw an SVG instead, as src/components/sample-avatar.svg does.
 */
const RASTER_ALLOWED: readonly string[] = [];

/**
 * Hosts a file may link to that are not reserved example domains, each with every file that uses it, and the only path
 * it may link to there where not every path may be linked to. An image there still fails.
 */
const LINK_HOSTS: ReadonlyArray<{ host: string; path?: RegExp }> = [
    { host: 'npm.pkg.github.com' }, // package-manifest.test.ts: the registry the package publishes to, and its .npmrc token line
    // components/docs/steps.stories.tsx and steps.test.tsx: the clone link of Loom's repository, the product the docs describe, shown as a docs step
    { host: 'github.com', path: /^\/workflowable\/loom(?:\.git)?(?:[/?#]|$)/ },
    { host: 'www.w3.org', path: /^\/2000\/svg$/ }, // sample-avatar.svg: the SVG namespace, a name that loads nothing
];

/**
 * A URL, with its host and the rest: http(s) in any case, or protocol-relative after a quote, a ( or an =. A browser
 * reads a backslash in a URL as a slash, so the slashes after the scheme may be backslashes, and a backslash ends the host.
 */
const URL_PATTERN = /(?:\bhttps?:[/\\]{2,}|(?<=['"`(=]\s*)\/\/)(\[[^\]\s]*\]|[^\s/\\'"`()<>?#:]+)([^\s'"`)<>]*)/gi;

/** A text that starts as a URL does from its scheme on, with its host and the rest: so //host, after a computed scheme and colon, and ://host, after a computed scheme. */
const URL_START = /^(?:[a-z][a-z\d+.-]*)?:?\/\/(\[[^\]\s]*\]|[^\s/\\'"`()<>?#:]+)([^\s'"`)<>]*)/i;

/** A URL that names an image file. */
const IMAGE_FILE = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|bmp)(?:[?#]|$)/i;

/** Source that ends where an image's URL, or the expression that builds it, starts: a src, srcSet or poster, a CSS url(), or an SVG <image>'s href. */
const IMAGE_POSITION = /(?:\b(?:src|srcSet|poster)['"]?\s*[=:]\s*\{?\s*['"`]?|\burl\(\s*['"]?|<image\b[^>]*\bhref\s*=\s*\{?\s*['"`]?)$/i;

/** Source that ends where a URL, or the expression that builds it, starts as the value of a named constant or key, with that name. */
const NAMED_VALUE = /([A-Za-z_$][\w$-]*)['"]?\s*[:=]\s*\{?\s*['"`]?$/;

/** A word of a key's or constant's name that names an image: it holds avatar, image, img, photo, picture or icon, as gravatar, avatarurl and favicon do, or starts with logo, but not with logout. */
const IMAGE_WORD = /avatar|image|img|photo|picture|icon|^logo(?!ut)/i;

/** An inline raster image. An inline SVG, data:image/svg+xml, is drawn, not a photo. */
const DATA_IMAGE = /data:image\/(?:png|jpe?g|gif|webp|avif)\b/gi;

/** A handle given as alt text, in JSX (alt="@…") or object form (alt: '@…'). */
const HANDLE_ALT = /\balt['"]?\s*[:=]\s*\{?\s*['"`](@[^'"`]*)/g;

/** A text that is only a handle. */
const HANDLE = /^@[A-Za-z0-9_-]{1,39}$/;

/** CSS at-rules and Tailwind's directives and variants, which read like a handle but name no one. */
const AT_RULES = [
    '@container',
    '@theme',
    '@apply',
    '@layer',
    '@media',
    '@supports',
    '@keyframes',
    '@import',
    '@tailwind',
    '@utility',
    '@variant',
    '@custom-variant',
    '@source',
    '@plugin',
    '@config',
    '@reference',
];

/** An email address's domain, ending in a TLD of two or more letters: after a name, after the } that ends a template's ${…}, or after a quote, as in first + '@domain'. */
const EMAIL = /(?:[A-Za-z0-9._%+}-]|['"`])@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b/g;

/** A whole version number, with its prerelease and build parts (semver.org's pattern), as a package's tag after its @ is. */
const VERSION =
    /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

/** A file whose text may write a character as an HTML entity: markup and docs. JSX text and attributes are decoded where they are read. */
const ENTITY_FILE = /\.(?:html|svg|mdx?)$/i;

/** Text without its format characters, such as a zero-width space or a soft hyphen, which show as nothing. */
const dropFormat = (text: string) => text.replace(/\p{Cf}/gu, '');

/** Text with its HTML entities decoded by the whole HTML table, the legacy forms with no semicolon too, and its format characters dropped. */
const decode = (text: string) => dropFormat(decodeHTML(text));

/** A document's comments, by its type: slash-star comments in a stylesheet, <!-- … --> in HTML, SVG and Markdown, and a slash-star comment in braces in MDX. JSON has none. */
const commentPattern = (path: string): RegExp | undefined =>
    /\.css$/i.test(path)
        ? /\/\*[\s\S]*?\*\//g
        : /\.(?:html|svg|md)$/i.test(path)
          ? /<!--[\s\S]*?-->/g
          : /\.mdx$/i.test(path)
            ? /\{\s*\/\*[\s\S]*?\*\/\s*\}/g
            : undefined;

/** A document's text with each of its comments made a blank line, so that a run of words ends there. */
const stripComments = (path: string, text: string) => {
    const pattern = commentPattern(path);

    return pattern ? text.replace(pattern, '\n\n') : text;
};

/** Quoted text on one line in a comment. A quote inside or after a word, as an apostrophe is, neither opens nor closes it. */
const QUOTED = /(?<![\p{L}\p{N}])(['"`])((?:(?!\1)[^\n])+?)\1(?![\p{L}\p{N}])/gu;

/** An @author tag's value, to the end of its line or its comment. */
const AUTHOR = /@author\b[^\S\n]*([^\n]*?)[^\S\n]*(?:\*\/|-->|\n|$)/g;

/** A domain reserved for examples (RFC 2606, RFC 6761): example.com, .org and .net and their subdomains, or a .test, .example, .invalid or .localhost one. */
const isReservedDomain = (domain: string) =>
    /^(?:(?:.+\.)?example\.(?:com|org|net)|.+\.(?:test|example|invalid|localhost))$/i.test(domain);

/** This machine: localhost itself, a 127.0.0.0/8 address or [::1]. */
const isLoopback = (host: string) => /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(host);

/** Whether a file may link to this host and the rest of the URL: a reserved example domain, or a host, and path, that LINK_HOSTS lists. */
const isLink = (host: string, rest: string) =>
    isReservedDomain(host) || LINK_HOSTS.some((link) => link.host === host.toLowerCase() && (link.path?.test(rest) ?? true));

type Kind = 'name' | 'url' | 'handle' | 'email' | 'fallback' | 'alt' | 'raster';
type Category = 'story' | 'test' | 'source' | 'raster';

const categoryOf = (path: string): Category =>
    RASTER.test(path) ? 'raster' : /\.stories\.tsx?$/.test(path) ? 'story' : /\.test\.tsx?$/.test(path) ? 'test' : 'source';

/**
 * Stories and tests are checked for names, links, images, handles and emails, and stories for their avatars too.
 * Everything else, component source, fixture modules, test helpers, data files and the Storybook config, is checked for
 * names, links, images and emails. A raster image is checked for its place on the allow-list.
 */
const CHECKS: Record<Category, Kind[]> = {
    story: ['name', 'url', 'handle', 'email', 'fallback', 'alt'],
    test: ['name', 'url', 'handle', 'email'],
    source: ['name', 'url', 'email'],
    raster: ['raster'],
};

/** A TypeScript or JavaScript file, read through the TypeScript parser. Any other file is read as text. */
const SCRIPT = /\.[cm]?[jt]sx?$/;

const parse = (path: string, source: string) =>
    ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

/** The literal text of each same-file const, by name. */
type Constants = ReadonlyMap<string, string>;

const NO_CONSTANTS: Constants = new Map();

/** An expression without the parentheses, as, satisfies, ! or <T> around it. */
function unwrap(node: ts.Node): ts.Node {
    return ts.isParenthesizedExpression(node) ||
        ts.isAsExpression(node) ||
        ts.isSatisfiesExpression(node) ||
        ts.isNonNullExpression(node) ||
        ts.isTypeAssertionExpression(node)
        ? unwrap(node.expression)
        : node;
}

/** The text of [literal, …].join(literal?) when every part is literal text, or undefined. */
function literalJoin(node: ts.Node, constants: Constants): string | undefined {
    if (
        !ts.isCallExpression(node) ||
        !ts.isPropertyAccessExpression(node.expression) ||
        node.expression.name.text !== 'join' ||
        node.arguments.length > 1
    ) {
        return undefined;
    }

    const array = unwrap(node.expression.expression);

    if (!ts.isArrayLiteralExpression(array)) {
        return undefined;
    }

    const items = array.elements.map((item) => joinedText(item, constants));
    const separator = node.arguments.length === 1 ? joinedText(node.arguments[0], constants) : ',';

    return separator !== undefined && items.every((item) => item !== undefined) ? items.join(separator) : undefined;
}

/** A + chain's or a template's parts, in order: each literal's text, a same-file const's text, and each other expression as a node. */
function partsOf(node: ts.Node, constants: Constants): Array<string | ts.Node> {
    const inner = unwrap(node);

    if (ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner)) {
        return [inner.text];
    }

    if (ts.isIdentifier(inner) && constants.has(inner.text)) {
        return [constants.get(inner.text)!];
    }

    if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        return [...partsOf(inner.left, constants), ...partsOf(inner.right, constants)];
    }

    if (ts.isTemplateExpression(inner)) {
        return [inner.head.text, ...inner.templateSpans.flatMap((span) => [...partsOf(span.expression, constants), span.literal.text])];
    }

    const joined = literalJoin(inner, constants);

    return joined === undefined ? [inner] : [joined];
}

/** The text of an expression made only of literal text, joined with +, ${…} or [….join(…)], or undefined if any part is computed. */
function joinedText(node: ts.Node, constants: Constants): string | undefined {
    const parts = partsOf(node, constants);

    return parts.every((part) => typeof part === 'string') ? parts.join('') : undefined;
}

/** The literal text each same-file const is bound to, by name, in the order they are written. A name bound twice, to different text, is left out. */
function constantsOf(file: ts.SourceFile): Constants {
    const constants = new Map<string, string>();
    const clashes = new Set<string>();
    const visit = (node: ts.Node): void => {
        if (
            ts.isVariableDeclaration(node) &&
            ts.isIdentifier(node.name) &&
            node.initializer &&
            (ts.getCombinedNodeFlags(node) & ts.NodeFlags.Const) !== 0
        ) {
            const name = node.name.text;
            const text = joinedText(node.initializer, constants);

            if (text !== undefined && !clashes.has(name)) {
                if (constants.has(name) && constants.get(name) !== text) {
                    constants.delete(name);
                    clashes.add(name);
                } else {
                    constants.set(name, text);
                }
            }
        }

        ts.forEachChild(node, visit);
    };

    visit(file);

    return constants;
}

/** Each full name an object's fields hold split in two, as a first and a last part, joined with a space. */
function splitNames(fields: ReadonlyArray<readonly [string, string]>): string[] {
    return NAME_PARTS.flatMap(([firstKey, lastKey]) => {
        const first = fields.find(([key]) => firstKey.test(key))?.[1];
        const last = fields.find(([key]) => lastKey.test(key))?.[1];

        return first !== undefined && last !== undefined ? [`${first} ${last}`] : [];
    });
}

/**
 * The name each row of a table of row tuples starts with: in an array of arrays that all have one shape, each row's
 * first and second elements, when both are literal text and each is a lone capitalised word, joined with a space. A row
 * that starts with a computed value, as [NAMES[0], 'Owner', 'Active'] does, starts with no name to read.
 */
function tupleNames(node: ts.ArrayLiteralExpression, constants: Constants): string[] {
    const rows = node.elements.map(unwrap);

    if (rows.length === 0 || !rows.every(ts.isArrayLiteralExpression)) {
        return [];
    }

    const shapeOf = (row: ts.ArrayLiteralExpression) => row.elements.map((element) => (joinedText(element, constants) === undefined ? '-' : 't')).join('');
    const shape = shapeOf(rows[0]);

    if (!shape.startsWith('tt') || !rows.every((row) => shapeOf(row) === shape)) {
        return [];
    }

    return rows.flatMap((row) => {
        const name = row.elements.slice(0, 2).map((element) => joinedText(element, constants)!);

        return name.every((part) => LONE_WORD.test(part)) ? [name.join(' ')] : [];
    });
}

/** The strings in a JSON file, keys and values, and each name an object splits into first and last fields; or the whole text if it does not parse. */
function jsonTexts(source: string): string[] {
    const strings: string[] = [];
    const collect = (value: unknown): void => {
        if (typeof value === 'string') {
            strings.push(value);
        } else if (value && typeof value === 'object') {
            const entries = Object.entries(value);

            if (!Array.isArray(value)) {
                strings.push(...splitNames(entries.filter((entry): entry is [string, string] => typeof entry[1] === 'string')));
            }

            for (const [key, item] of entries) {
                strings.push(key);
                collect(item);
            }
        }
    };

    try {
        collect(JSON.parse(source));
    } catch {
        return [source];
    }

    return strings;
}

/** A run of a script's text, with where the expression that holds it starts. */
type Run = { text: string; start: number };

/**
 * The runs of text in a script: each string, template and regex literal and each run of JSX text, with adjacent literal
 * text joined ('a' + 'b', `${'a'}b`, ['a', 'b'].join(' '), JSX text with {' '}, and a same-file const where one is
 * named); each name an object splits into first and last fields; and each name a table of row tuples starts its rows
 * with. A computed part, or a child element, ends a run. JSX text and attributes have their HTML entities decoded.
 */
function runsOf(path: string, source: string): Run[] {
    const file = parse(path, source);
    const constants = constantsOf(file);
    const runs: Run[] = [];
    const push = (text: string, start: number) => {
        if (text !== '') {
            runs.push({ text, start });
        }
    };
    const pushRuns = (parts: Array<string | ts.Node>, start: number) => {
        let run: string[] = [];
        const flush = () => {
            push(run.join(''), start);
            run = [];
        };

        for (const part of parts) {
            if (typeof part === 'string') {
                run.push(part);
            } else {
                flush();
                visit(part);
            }
        }

        flush();
    };
    const childParts = (child: ts.JsxChild): Array<string | ts.Node> => {
        if (ts.isJsxText(child)) {
            return [decode(child.text)];
        }

        if (ts.isJsxExpression(child)) {
            const text = child.expression ? joinedText(child.expression, constants) : '';

            return text === undefined ? [child] : [text];
        }

        return [child];
    };
    const visit = (node: ts.Node): void => {
        const joined = literalJoin(node, constants);

        if ((ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) || ts.isTemplateExpression(node)) {
            pushRuns(partsOf(node, constants), node.getStart(file));
        } else if (joined !== undefined) {
            push(joined, node.getStart(file));
        } else if (ts.isJsxElement(node)) {
            visit(node.openingElement);
            pushRuns(node.children.flatMap(childParts), node.openingElement.end);
            visit(node.closingElement);
        } else if (ts.isJsxFragment(node)) {
            pushRuns(node.children.flatMap(childParts), node.openingFragment.end);
        } else if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) {
            push(ts.isJsxText(node) || ts.isJsxAttribute(node.parent) ? decode(node.text) : node.text, node.getStart(file));
        } else if (ts.isRegularExpressionLiteral(node)) {
            push(node.text.slice(1, node.text.lastIndexOf('/')), node.getStart(file));
        } else {
            if (ts.isObjectLiteralExpression(node)) {
                splitNames(fieldsOf(node, constants)).forEach((name) => push(name, node.getStart(file)));
            }

            if (ts.isArrayLiteralExpression(node)) {
                tupleNames(node, constants).forEach((name) => push(name, node.getStart(file)));
            }

            ts.forEachChild(node, visit);
        }
    };

    visit(file);

    return runs;
}

/** The texts of a file: a script's runs of text; a JSON file's strings, and its split names; any other file's whole text, without its comments. */
function textsOf(path: string, source: string): string[] {
    if (!SCRIPT.test(path)) {
        return path.endsWith('.json') ? jsonTexts(source) : [stripComments(path, source)];
    }

    return runsOf(path, source).map(({ text }) => text);
}

/** An object literal's fields whose key and value are both literal text. */
function fieldsOf(node: ts.ObjectLiteralExpression, constants: Constants): Array<readonly [string, string]> {
    return node.properties.flatMap((property) => {
        if (!ts.isPropertyAssignment(property) || !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) {
            return [];
        }

        const value = joinedText(property.initializer, constants);

        return value === undefined ? [] : [[property.name.text, value] as const];
    });
}

/** Each string and template literal in a TypeScript file on its own, unjoined. */
function literalsOf(path: string, source: string): string[] {
    if (!SCRIPT.test(path)) {
        return [];
    }

    const literals: string[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
            literals.push(node.text);
        }

        ts.forEachChild(node, visit);
    };

    visit(parse(path, source));

    return literals;
}

/** Where each comment in a TypeScript file starts and ends, as its parser reads it. */
function commentsOf(path: string, source: string): Array<[number, number]> {
    const file = parse(path, source);
    const comments = new Map<number, number>();
    // A comment is trivia before a token. JSX text is not trivia, so it holds no comment, whatever it reads.
    const visit = (node: ts.Node): void => {
        if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) {
            return;
        }

        if (node.kind <= ts.SyntaxKind.LastToken) {
            if (node.kind !== ts.SyntaxKind.JsxText && node.kind !== ts.SyntaxKind.JsxTextAllWhiteSpaces) {
                for (const { pos, end } of ts.getLeadingCommentRanges(source, node.pos) ?? []) {
                    comments.set(pos, end);
                }
            }

            return;
        }

        node.getChildren(file).forEach(visit);
    };

    visit(file);

    return [...comments];
}

/** Where each comment in a file starts and ends: as TypeScript's parser reads them in a script, and by the file's own comment syntax in any other file. */
function commentRangesOf(path: string, source: string): Array<[number, number]> {
    if (SCRIPT.test(path)) {
        return commentsOf(path, source);
    }

    const pattern = commentPattern(path);

    return pattern ? [...source.matchAll(pattern)].map((match): [number, number] => [match.index, match.index + match[0].length]) : [];
}

/** The quoted text and @author values in a file's comments, which the name check reads. A comment's prose is not read. */
function commentTextsOf(path: string, source: string): string[] {
    return commentRangesOf(path, source).flatMap(([start, end]) => {
        const comment = source.slice(start, end);

        return [...[...comment.matchAll(QUOTED)].map((match) => match[2]), ...[...comment.matchAll(AUTHOR)].map((match) => match[1])];
    });
}

/** Each JSX element with this tag name: its attributes, and its children unless it closes itself. */
function elementsOf(path: string, source: string, tag: string) {
    const file = parse(path, source);
    const elements: Array<{ attributes: ts.JsxAttributes; children?: ts.NodeArray<ts.JsxChild> }> = [];
    const visit = (node: ts.Node): void => {
        if (ts.isJsxElement(node) && node.openingElement.tagName.getText(file) === tag) {
            elements.push({ attributes: node.openingElement.attributes, children: node.children });
        } else if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(file) === tag) {
            elements.push({ attributes: node.attributes });
        }

        ts.forEachChild(node, visit);
    };

    visit(file);

    return elements;
}

/** The literal text of an element's children, entities decoded, or undefined if a child is computed or an element. */
function childrenText(children: ts.NodeArray<ts.JsxChild>, constants: Constants): string | undefined {
    const parts = children.map((child) =>
        ts.isJsxText(child)
            ? decode(child.text)
            : ts.isJsxExpression(child)
              ? child.expression
                  ? joinedText(child.expression, constants)
                  : ''
              : undefined,
    );

    return parts.every((part) => part !== undefined) ? parts.join('') : undefined;
}

/** The literal values an element's alt takes, as an attribute or in a spread object. A computed alt is skipped. */
function altsOf(attributes: ts.JsxAttributes, constants: Constants): string[] {
    return attributes.properties
        .flatMap((property): Array<string | undefined> => {
            if (ts.isJsxAttribute(property) && property.name.getText() === 'alt') {
                const value = property.initializer;

                if (value && ts.isStringLiteral(value)) {
                    return [decode(value.text)];
                }

                return [value && ts.isJsxExpression(value) && value.expression ? joinedText(value.expression, constants) : undefined];
            }

            if (ts.isJsxSpreadAttribute(property) && ts.isObjectLiteralExpression(property.expression)) {
                return property.expression.properties
                    .filter((item): item is ts.PropertyAssignment => ts.isPropertyAssignment(item) && item.name.getText() === 'alt')
                    .map((item) => joinedText(item.initializer, constants));
            }

            return [];
        })
        .filter((alt): alt is string => alt !== undefined);
}

/** The words of a camelCase, PascalCase, snake_case, kebab-case or CONSTANT_CASE name. */
const wordsOf = (name: string) => name.split(/[-_$]+|(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/).filter(Boolean);

/** Whether source ends where a URL starts as the value of a key or constant whose name names an image, as avatarUrl, gravatarUrl and logo-src do, but logoutUrl does not. */
const isImageKey = (before: string) => {
    const name = NAMED_VALUE.exec(before)?.[1];

    return name !== undefined && wordsOf(name).some((word) => IMAGE_WORD.test(word));
};

/** What a check finds in a file: each name, URL, handle, domain, initials, alt or image it fails on. */
function findingsOf(kind: Kind, path: string, source: string): string[] {
    const people: readonly string[] = [...SAMPLE_PEOPLE, SAMPLE_LONG_NAME];
    const text = dropFormat(ENTITY_FILE.test(path) ? decodeHTML(source) : source);
    // A script's runs of text joined from literals, which the URL and email checks read as well as its source.
    const runs = () => (SCRIPT.test(path) ? runsOf(path, text) : []);
    const constants = () => (SCRIPT.test(path) ? constantsOf(parse(path, text)) : NO_CONSTANTS);

    switch (kind) {
        case 'name':
            return [...textsOf(path, text), ...commentTextsOf(path, text)]
                .flatMap((each) => [...each.matchAll(SCRIPT.test(path) ? SCRIPT_NAME : DOCUMENT_NAME)].map((match) => match[0].replace(/\s+/gu, ' ')))
                .flatMap(withoutStopWords)
                .filter((name) => !people.includes(name) && !LABELS.includes(name));
        case 'url': {
            // In every file, a link fails unless its host is this machine, a reserved example domain or one LINK_HOSTS
            // lists, or it sits in a comment. An image fails at any host but this machine, in a comment too: a URL that
            // names an image file, or that starts where a src, srcSet, poster, CSS url() or SVG <image> href does, or
            // as the value of a key or constant whose name names an image. A URL in a joined run is judged by where its
            // expression starts. An inline raster image fails anywhere.
            const comments = commentRangesOf(path, text);
            const inComment = (index: number) => comments.some(([start, end]) => start <= index && index < end);
            const fails = ([url, host, rest]: RegExpExecArray, at: number, commented: boolean) => {
                const before = text.slice(Math.max(0, at - 200), at);
                const image = IMAGE_FILE.test(url) || IMAGE_POSITION.test(before) || isImageKey(before);

                return !isLoopback(host) && (image || (!commented && !isLink(host, rest)));
            };
            const found = [...text.matchAll(URL_PATTERN)].filter((match) => fails(match, match.index, inComment(match.index)));
            const joined = runs();
            // A URL in a run joined from literals, as in 'http' + 's://…' or [….].join('/'), or one whose scheme is
            // computed, as in `${location.protocol}//host/…` or `${scheme}://host/…`.
            const built = joined.flatMap(({ text: run, start }) =>
                [...run.matchAll(URL_PATTERN), URL_START.exec(run)].filter((match): match is RegExpExecArray => match !== null && fails(match, start, false)),
            );
            const inline = [text, ...joined.map((run) => run.text)].flatMap((each) => [...each.matchAll(DATA_IMAGE)].map(([data]) => data));
            // A URL built from parts, as in 'https://' + host: a literal or run that ends in ://, which names no host to judge.
            const parts = [...literalsOf(path, text), ...joined.map((run) => run.text)].filter((each) => each.endsWith('://'));

            return [...new Set([...[...found, ...built].map(([url]) => url), ...inline, ...parts])];
        }
        case 'handle':
            return [
                ...new Set([
                    ...[...text.matchAll(HANDLE_ALT)].map((match) => match[1]),
                    ...textsOf(path, text)
                        .map((each) => each.trim())
                        .filter((each) => HANDLE.test(each) && !AT_RULES.includes(each)),
                ]),
            ];
        case 'email':
            return [...new Set([text, ...runs().map((run) => run.text)].flatMap((each) => [...each.matchAll(EMAIL)].map((match) => match[1])))].filter(
                (domain) => !isReservedDomain(domain) && !VERSION.test(domain),
            );
        case 'fallback':
            // Initials computed in {…} are skipped: the names and handles they come from are checked where they are written.
            return elementsOf(path, text, 'AvatarFallback')
                .flatMap(({ children }) => (children ? [childrenText(children, constants())] : []))
                .filter((each): each is string => each !== undefined)
                .map((each) => each.trim())
                .filter((each) => !SAMPLE_INITIALS.includes(each));
        case 'alt':
            return elementsOf(path, text, 'AvatarImage')
                .flatMap(({ attributes }) => altsOf(attributes, constants()))
                .filter((alt) => alt !== SAMPLE_ALT);
        case 'raster':
            return RASTER_ALLOWED.includes(path) ? [] : [path];
    }
}

/** What each check is for, as its test is named. */
const TITLES: Record<Kind, string> = {
    name: 'takes every full name from src/sample-people.ts or the labels',
    url: 'loads nothing from another host, and inlines no raster image',
    handle: 'holds no handle, as alt text or on its own',
    email: 'uses only reserved example domains in email addresses',
    fallback: 'shows the sample initials in every avatar fallback',
    alt: 'gives every avatar image the sample alt text',
    raster: 'is a raster image on the allow-list',
};

/** The stories modules on this branch when this check was last changed: the scan must find at least these. */
const STORY_MODULES = 39;

it('finds every kind of file it scans', () => {
    expect(scannedLike(/\.stories\.tsx?$/).length, 'stories').toBeGreaterThanOrEqual(STORY_MODULES);
    expect(scannedLike(/\.test\.tsx?$/).length, 'tests').toBeGreaterThan(0);
    expect(scannedLike(/^\.\/(?!.*\.(?:stories|test)\.tsx?$).*\.tsx?$/).length, 'component source').toBeGreaterThan(0);
    expect(scannedLike(/^\.\.\/\.storybook\/.*\.tsx?$/).length, 'Storybook config').toBeGreaterThan(0);
    expect(scannedLike(/\.(?:json|css|svg|html|mdx?)$/i).length, 'data files and stylesheets').toBeGreaterThan(0);
});

it('reads every file git lists under src and .storybook, dotfiles too', () => {
    expect(onDisk.filter((path) => !(path in scanned))).toEqual([]);
});

/** Runs body on a new git repository in a temporary folder that holds this repository's .gitignore. Its git folder sits apart, so the tree holds only a .git file. */
function inRepository(body: (root: string) => void) {
    const base = mkdtempSync(join(tmpdir(), 'sample-data-'));
    const root = join(base, 'tree');

    try {
        execFileSync('git', ['init', '-q', `--separate-git-dir=${join(base, 'git')}`, root], { stdio: 'ignore' });
        writeFileSync(join(root, '.gitignore'), readFileSync(join(SRC, '../.gitignore')));
        body(root);
    } finally {
        rmSync(base, { recursive: true, force: true });
    }
}

/** Runs git in a repository. */
const git = (root: string, ...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });

it('lists what git lists: a tracked file, an untracked one, a dotfile and a file in a dot-folder, but nothing ignored', () => {
    inRepository((root) => {
        mkdirSync(join(root, '.fixtures'));
        mkdirSync(join(root, 'node_modules', 'pkg'), { recursive: true });
        writeFileSync(join(root, '.face.jpg'), '');
        writeFileSync(join(root, '.fixtures', 'rows.json'), '[]');
        writeFileSync(join(root, 'node_modules', 'pkg', 'index.js'), '');
        writeFileSync(join(root, 'tracked.ts'), '');
        git(root, 'add', 'tracked.ts');
        writeFileSync(join(root, 'untracked.ts'), '');

        expect(filesUnder(root).sort()).toEqual(['.face.jpg', '.fixtures/rows.json', '.gitignore', 'tracked.ts', 'untracked.ts']);
    });
});

it("does not list a force-added .DS_Store that holds Finder's header, but lists a dotfile beside it", () => {
    inRepository((root) => {
        writeFileSync(join(root, '.DS_Store'), Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x01, 0x42, 0x75, 0x64, 0x31]), Buffer.alloc(24)]));
        git(root, 'add', '-f', '.DS_Store');
        writeFileSync(join(root, '.hidden.json'), '{}');

        expect(filesUnder(root).sort()).toEqual(['.gitignore', '.hidden.json']);
    });
});

// Round 6
it('lists a .DS_Store that is not Finder metadata', () => {
    inRepository((root) => {
        writeFileSync(join(root, '.DS_Store'), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
        git(root, 'add', '-f', '.DS_Store');

        expect(filesUnder(root).sort()).toEqual(['.DS_Store', '.gitignore']);
    });
});

it("does not list an editor's swap, auto-save or backup file, which .gitignore names", () => {
    inRepository((root) => {
        writeFileSync(join(root, 'rows.ts'), '');
        writeFileSync(join(root, '.rows.ts.swp'), '');
        writeFileSync(join(root, '#rows.ts#'), '');
        writeFileSync(join(root, 'rows.ts~'), '');

        expect(filesUnder(root).sort()).toEqual(['.gitignore', 'rows.ts']);
    });
});

// A symbolic link needs a privilege on Windows, which the CI matrix holds.
it.skipIf(process.platform === 'win32')("does not list emacs's lock file, a link to nothing that .gitignore names", () => {
    inRepository((root) => {
        writeFileSync(join(root, 'rows.ts'), '');
        symlinkSync('sample@host.1:1', join(root, '.#rows.ts'));

        expect(filesUnder(root).sort()).toEqual(['.gitignore', 'rows.ts']);
    });
});

it.skipIf(process.platform === 'win32')('does not read a link to nothing that git lists', () => {
    inRepository((root) => {
        symlinkSync('missing.ts', join(root, 'rows.ts'));

        expect(filesUnder(root)).toEqual(['.gitignore']);
    });
});

it('fails with a clear message where git cannot list the files', () => {
    const base = mkdtempSync(join(tmpdir(), 'sample-data-'));

    try {
        expect(() => filesUnder(join(base, 'missing'))).toThrow(/^The scan lists its files with git ls-files, which failed in /);
    } finally {
        rmSync(base, { recursive: true, force: true });
    }
});

it('reads the text of every file but a raster image', () => {
    expect(Object.entries(scanned).filter(([path, source]) => categoryOf(path) !== 'raster' && source.trim() === '').map(([path]) => path)).toEqual([]);
});

describe.each(Object.entries(scanned))('%s', (path, source) => {
    it.each(CHECKS[categoryOf(path)].map((kind) => [TITLES[kind], kind] as const))('%s', (_title, kind) => {
        expect(findingsOf(kind, path, source)).toEqual([]);
    });
});

// The checks themselves, on invented values that each check must flag or pass.
describe('the checks', () => {
    const story = './components/table.stories.tsx';
    const test = './components/table.test.tsx';
    const avatarStory = './components/avatar.stories.tsx';
    /** Every check a file of this kind gets, as the scan of the tree runs them. */
    const scan = (path: string, source: string) => CHECKS[categoryOf(path)].flatMap((kind) => findingsOf(kind, path, source));

    it("flags a full name given as an input's default value in the Dialog story", () => {
        expect(findingsOf('name', './components/dialog.stories.tsx', '<Input defaultValue="Rowan Pellamy" />')).toEqual([
            'Rowan Pellamy',
        ]);
    });

    it('flags a name with a Mc prefix', () => {
        expect(findingsOf('name', story, "const rows = [{ name: 'Fenna McQuarrel' }];")).toEqual(['Fenna McQuarrel']);
    });

    it('flags a name with an apostrophe', () => {
        expect(findingsOf('name', story, `const rows = [{ name: "Tamsin O'Varrow" }];`)).toEqual(["Tamsin O'Varrow"]);
    });

    it('flags a name in JSX text', () => {
        expect(findingsOf('name', story, 'const cell = <TableCell>Ilsa Brandwyke</TableCell>;')).toEqual(['Ilsa Brandwyke']);
    });

    it.each(['Install Loom', 'Your Playwright', 'For Claude Code'])('passes the docs heading %s once its leading function word is dropped', (heading) => {
        expect(findingsOf('name', story, `const heading = <h2>${heading}</h2>;`)).toEqual([]);
    });

    it('flags the name left after a leading stop word', () => {
        expect(findingsOf('name', story, 'const by = <p>By Jane Doe</p>;')).toEqual(['Jane Doe']);
        expect(findingsOf('name', story, 'const by = <p>For Rowan Pellamy</p>;')).toEqual(['Rowan Pellamy']);
    });

    // Given names that are also function words: An and My (Vietnamese), Go (Japanese). The surnames are fictional.
    it.each(['An Pellamy', 'My Haddleby', 'Go Brandwyke'])('flags the full name %s, whose given name is also a function word', (name) => {
        expect(findingsOf('name', story, `const owner = <p>${name}</p>;`)).toEqual([name]);
    });

    it('does not drop a word that is also a given name', () => {
        expect(findingsOf('name', story, 'const by = <p>Will Pellamy</p>;')).toEqual(['Will Pellamy']);
    });

    it('links to the library repository on github.com, but to no other path there', () => {
        expect(findingsOf('url', story, "const a = 'https://github.com/workflowable/loom.git';")).toEqual([]);
        expect(findingsOf('url', story, "const a = 'https://github.com/workflowable/loom';")).toEqual([]);
        expect(findingsOf('url', story, "const a = 'https://github.com/workflowable/loom-extras';")).toEqual(['https://github.com/workflowable/loom-extras']);
        expect(findingsOf('url', story, "const a = 'https://github.com/someone-else/loom.git';")).toEqual(['https://github.com/someone-else/loom.git']);
    });

    it('flags a name inside a longer string, in a test too', () => {
        expect(findingsOf('name', test, "it('shows Corin Haddleby as the owner', () => {});")).toEqual(['Corin Haddleby']);
    });

    it.each(['Rowan J. Pellamy', 'Brisa van Calloway', 'Quilla DeVarrow', 'Hale FitzOrran', 'Élodie Brassaint', 'Zoë Thrandquist'])(
        'flags %s: a middle initial, a particle, a prefix or an accented letter',
        (name) => {
            expect(findingsOf('name', story, `const rows = [{ name: '${name}' }];`)).toEqual([name]);
        },
    );

    it('flags a name that JSX text wraps over two lines', () => {
        expect(findingsOf('name', story, 'const cell = (\n    <p>\n        Rowan\n        Pellamy\n    </p>\n);')).toEqual(['Rowan Pellamy']);
    });

    it.each([
        ['a test title', `it("shows 'Talis Grenmoor' as the owner", () => {});`],
        ['JSX text', "const cell = <p>Owner: 'Talis Grenmoor'</p>;"],
    ])('flags a name after an opening single quote, in %s', (_place, source) => {
        expect(findingsOf('name', test, source)).toEqual(['Talis Grenmoor']);
    });

    it.each([
        ['literals joined with +', "const owner = 'Talis ' + 'Grenmoor';"],
        ["a literal in a template's ${…}", "const owner = `${'Talis'} Grenmoor`;"],
        ["JSX text joined with {' '}", "const cell = <p>Talis{' '}Grenmoor</p>;"],
        ['a regex literal', 'screen.getByText(/Talis Grenmoor/);'],
    ])('flags a name in %s', (_form, source) => {
        expect(findingsOf('name', test, source)).toEqual(['Talis Grenmoor']);
    });

    it('passes a sample person and a label', () => {
        expect(findingsOf('name', story, `const rows = [{ name: '${SAMPLE_PEOPLE[0]}', header: 'Created At' }];`)).toEqual([]);
    });

    it('passes a label only as a whole run, so a name beside one is still flagged', () => {
        expect(findingsOf('name', story, "const header = 'Talis Created At';")).toEqual(['Talis Created At']);
    });

    it.each(['./lib/grid/sample-rows.ts', './test-support.tsx', './components/avatar.tsx', '../.storybook/fake-adapter.ts'])(
        'checks names in %s',
        (path) => {
            expect(scan(path, "export const rows = [{ id: 1, name: 'Talis Grenmoor' }];")).toEqual(['Talis Grenmoor']);
        },
    );

    it('flags a name, an avatar URL and an email in a JSON fixture', () => {
        const source = JSON.stringify({ name: 'Talis Grenmoor', email: 'talis@mailhost.notatld', avatar: 'https://avatars.imaginary-host.notatld/u/4248' });

        expect(scan('./components/grid/sample-rows.json', source)).toEqual([
            'Talis Grenmoor',
            'https://avatars.imaginary-host.notatld/u/4248',
            'mailhost.notatld',
        ]);
    });

    it('flags a remote image in a stylesheet', () => {
        expect(scan('./components/sample.css', '.face { background: url(//avatars.imaginary-host.notatld/u/4249); }')).toEqual([
            '//avatars.imaginary-host.notatld/u/4249',
        ]);
    });

    it('flags a remote image in an SVG', () => {
        expect(scan('./components/sample.svg', '<svg><image width="64" height="64" href="https://avatars.imaginary-host.notatld/u/4250" /></svg>')).toEqual([
            'https://avatars.imaginary-host.notatld/u/4250',
        ]);
    });

    it('fails a raster image not on the allow-list', () => {
        expect(scan('./components/face.jpg', '')).toEqual(['./components/face.jpg']);
        expect(scan('../.storybook/face.PNG', '')).toEqual(['../.storybook/face.PNG']);
    });

    it('flags an avatar URL with no file extension, held in a variable', () => {
        const source = "const avatar = 'https://avatars.imaginary-host.notatld/u/4242';\nconst image = <AvatarImage src={avatar} />;";

        expect(findingsOf('url', avatarStory, source)).toEqual(['https://avatars.imaginary-host.notatld/u/4242']);
    });

    it.each([
        ['a protocol-relative', '<img src="//avatars.imaginary-host.notatld/u/4242" />'],
        ['an upper-case', '<img src="HTTPS://avatars.imaginary-host.notatld/u/4242" />'],
    ])('flags %s avatar URL', (_form, source) => {
        expect(findingsOf('url', avatarStory, source)).toHaveLength(1);
    });

    it('reads a backslash in a URL as a slash, so a reserved suffix after one does not hide the host', () => {
        expect(findingsOf('url', avatarStory, String.raw`const avatar = 'https://avatars.imaginary-host.notatld\\u.example.com';`)).toContain(
            String.raw`https://avatars.imaginary-host.notatld\\u.example.com`,
        );
    });

    it.each([
        ['joined with literals', "const avatar = 'https://' + 'avatars.imaginary-host.notatld' + '/u/4242';"],
        ['joined with a variable', "const avatar = 'https://' + host + '/u/4242';"],
    ])('flags a URL built from parts, %s', (_form, source) => {
        expect(findingsOf('url', avatarStory, source)).toContain('https://');
    });

    it('flags an inline raster image anywhere, but not an inline SVG', () => {
        const jpeg = '<AvatarImage src="data:image/jpeg;base64,/9j/4AAQSkZJRg" />';

        expect(findingsOf('url', avatarStory, jpeg)).toEqual(['data:image/jpeg']);
        expect(findingsOf('url', './components/avatar.tsx', jpeg)).toEqual(['data:image/jpeg']);
        expect(findingsOf('url', avatarStory, '<AvatarImage src="data:image/svg+xml;base64,PHN2Zy8+" />')).toEqual([]);
    });

    it('passes a link to a reserved example domain, but not an image there', () => {
        expect(findingsOf('url', avatarStory, '<a href="https://example.com/docs">Docs</a>')).toEqual([]);
        expect(findingsOf('url', avatarStory, '<img src="https://example.com/face.png" />')).toEqual(['https://example.com/face.png']);
    });

    it('fails a link in component source unless its host is allowed, as in a story', () => {
        const source =
            "const help = 'https://docs.imaginary-host.notatld/avatar';\nconst face = 'https://cdn.imaginary-host.notatld/face.png';\nconst docs = 'https://example.com/docs';";

        expect(findingsOf('url', './components/avatar.tsx', source)).toEqual([
            'https://docs.imaginary-host.notatld/avatar',
            'https://cdn.imaginary-host.notatld/face.png',
        ]);
    });

    it.each([
        ['a key that names an image', "const user = { avatarUrl: 'https://avatars.imaginary-host.notatld/u/4242' };"],
        ['a constant that names an image', "const AVATAR = 'https://avatars.imaginary-host.notatld/u/4242';"],
        ['a constant the file gives as a src', "const FALLBACK = 'https://avatars.imaginary-host.notatld/u/4242';\nconst face = <img src={FALLBACK} />;"],
        ["an SVG <image>'s href", '<image x="0" y="0" width="64" height="64" href="https://avatars.imaginary-host.notatld/u/4242" />'],
    ])('flags an image URL with no file extension in component source: %s', (_form, source) => {
        expect(findingsOf('url', './components/avatar.tsx', source)).toEqual([expect.stringContaining('https://avatars.imaginary-host.notatld/u/4242')]);
        expect(findingsOf('url', '../.storybook/fake-adapter.ts', source)).toHaveLength(1);
    });

    it.each(["expect(url).toBe('http://localhost/grids/users');", "const url = 'http://127.0.0.1:6006/x';", "const url = 'http://[::1]:6006/x';"])(
        "passes this machine's own address: %s",
        (source) => {
            expect(findingsOf('url', test, source)).toEqual([]);
        },
    );

    it('passes a link in a comment, but not an image there, and still checks an email there', () => {
        const source = "// See https://docs.imaginary-host.notatld/avatar and ops@mailhost.notatld\n/* https://cdn.imaginary-host.notatld/face.png */\nconst a = 1;";

        expect(findingsOf('url', avatarStory, source)).toEqual(['https://cdn.imaginary-host.notatld/face.png']);
        expect(findingsOf('email', avatarStory, source)).toEqual(['mailhost.notatld']);
    });

    it('reads a link in JSX text as a link, not as a comment', () => {
        expect(findingsOf('url', avatarStory, 'const c = <p>Visit https://docs.imaginary-host.notatld/avatar</p>;')).toEqual([
            'https://docs.imaginary-host.notatld/avatar',
        ]);
    });

    it.each([
        ['JSX', '<AvatarImage src={image} alt="@sample-handle" />'],
        ['object form', "<AvatarImage {...{ src: image, alt: '@sample-handle' }} />"],
    ])('flags a handle given as an alt in %s', (_form, source) => {
        expect(findingsOf('handle', avatarStory, source)).toEqual(['@sample-handle']);
    });

    it.each([
        ['given as an alt through a variable', "const handle = '@sample-handle';\nconst c = <AvatarImage src={img} alt={handle} />;"],
        ['in a field', "const rows = [{ username: '@sample-handle' }];"],
        ['in a title and JSX text', 'const c = <span title="@sample-handle">@sample-handle</span>;'],
    ])('flags a handle on its own, %s', (_form, source) => {
        expect(findingsOf('handle', avatarStory, source)).toEqual(['@sample-handle']);
    });

    it('passes a scoped package name', () => {
        expect(findingsOf('handle', avatarStory, "import { composeStory } from '@storybook/react-vite';")).toEqual([]);
        expect(findingsOf('email', avatarStory, "import { composeStory } from '@storybook/react-vite';")).toEqual([]);
    });

    it('gives every avatar image in a story the sample alt text, and skips a computed one', () => {
        expect(scan(avatarStory, '<AvatarImage src={image} alt="sample-handle" />')).toEqual(['sample-handle']);
        expect(scan(avatarStory, "<AvatarImage {...{ src: image, alt: 'sample-handle' }} />")).toEqual(['sample-handle']);
        expect(scan(avatarStory, '<AvatarImage src={image} alt="Sample User" />')).toEqual([]);
        expect(scan(avatarStory, '<AvatarImage src={image} alt={altOf(user)} />')).toEqual([]);
    });

    it('flags the domain of an email address built in a template literal', () => {
        const source = 'const email = `${first}${index}@mailhost.notatld`;';

        expect(findingsOf('email', './components/grid/managed-data-grid.stories.tsx', source)).toEqual(['mailhost.notatld']);
    });

    it('flags the domain of an email address built with +', () => {
        expect(findingsOf('email', test, "const email = first + '@mailhost.notatld';")).toEqual(['mailhost.notatld']);
    });

    it('does not read a prerelease version as an email address', () => {
        expect(findingsOf('email', test, "const tag = 'ui@1.2.0-beta.rc';")).toEqual([]);
    });

    it('flags an email address in the Storybook config', () => {
        expect(findingsOf('email', '../.storybook/fake-adapter.ts', "const owner = 'ops@mailhost.notatld';")).toEqual([
            'mailhost.notatld',
        ]);
    });

    it.each(['example.com', 'mail.example.com', 'example.org', 'lists.example.net', 'team.example', 'x.invalid', 'box.localhost', 'a.test'])(
        'treats %s as reserved',
        (domain) => {
            expect(isReservedDomain(domain)).toBe(true);
        },
    );

    it.each(['mailhost.notatld', 'example.co', 'example.com.notatld'])('does not treat %s as reserved', (domain) => {
        expect(isReservedDomain(domain)).toBe(false);
    });

    it('flags avatar fallback initials other than the sample ones', () => {
        expect(findingsOf('fallback', avatarStory, '<AvatarFallback>QX</AvatarFallback>')).toEqual(['QX']);
    });

    it('skips avatar fallback initials computed in {…}', () => {
        expect(findingsOf('fallback', avatarStory, '<AvatarFallback>{initialsOf(SAMPLE_PEOPLE[0])}</AvatarFallback>')).toEqual([]);
    });

    // Round 5
    it('passes a link to an allowed host in a test', () => {
        const source =
            "expect(manifest.publishConfig?.registry).toBe('https://npm.pkg.github.com');\nexpect(tokens).toEqual(['//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}']);";

        expect(findingsOf('url', './package-manifest.test.ts', source)).toEqual([]);
    });

    it('flags an image at an allowed host', () => {
        expect(findingsOf('url', './package-manifest.test.ts', '<img src="https://npm.pkg.github.com/face.png" />')).toEqual([
            'https://npm.pkg.github.com/face.png',
        ]);
    });

    it.each([
        '@container',
        '@theme',
        '@apply',
        '@layer',
        '@media',
        '@supports',
        '@keyframes',
        '@import',
        '@tailwind',
        '@utility',
        '@variant',
        '@custom-variant',
        '@source',
        '@plugin',
        '@config',
        '@reference',
    ])('does not read %s, a CSS at-rule or Tailwind word, as a handle', (word) => {
        expect(findingsOf('handle', story, `const c = <div className="${word}" />;\nexpect(css).toContain('${word}');`)).toEqual([]);
    });

    it('reads logo as an image key in logoUrl and logo-src, so an image there fails even at a reserved domain', () => {
        expect(findingsOf('url', './components/avatar.tsx', "const brand = { logoUrl: 'https://cdn.example.com/brand' };")).toHaveLength(1);
        expect(findingsOf('url', './components/avatar.tsx', "const brand = { 'logo-src': 'https://cdn.example.com/brand' };")).toHaveLength(1);
    });

    it('does not read logo in logoutUrl as an image key', () => {
        expect(findingsOf('url', './components/avatar.tsx', "const logoutUrl = 'https://auth.example.com/logout';")).toEqual([]);
    });

    it.each([
        ['Markdown', './components/docs/guide.md', '## Getting Started\n\nPass a sample adapter to the grid.', ['Getting Started']],
        ['MDX', './components/docs/tokens.mdx', '# Color Palette\n\nThe Design Tokens set each colour.', ['Color Palette', 'Design Tokens']],
    ])('ends a run of words at a blank line in %s', (_type, path, source, runs) => {
        expect(findingsOf('name', path, source)).toEqual(runs);
    });

    it('still flags a name that one line break splits inside a paragraph', () => {
        expect(findingsOf('name', './components/docs/guide.md', 'Please ask Talis\nGrenmoor about the grid.')).toEqual(['Talis Grenmoor']);
    });

    it('skips comments in a stylesheet and in markup for names, but still reads their emails', () => {
        expect(findingsOf('name', './components/grid/grid.css', '/* Brand Colors */\n:root { --brand: #333; }')).toEqual([]);
        expect(findingsOf('name', './components/empty.svg', '<svg><!-- Empty State --><rect /></svg>')).toEqual([]);
        expect(findingsOf('email', './components/grid/grid.css', '/* ops@mailhost.notatld */')).toEqual(['mailhost.notatld']);
    });

    it.each([
        ['a story', story, "const rows = [{ id: 1, firstName: 'Talis', lastName: 'Grenmoor' }];"],
        ['a story, as given and family names', story, "const rows = [{ givenName: 'Talis', familyName: 'Grenmoor' }];"],
        ['a story, as first and last', story, "const rows = [{ first: 'Talis', last: 'Grenmoor' }];"],
        ['a JSON fixture', './components/grid/users.json', '[{"first_name":"Talis","last_name":"Grenmoor"}]'],
    ])('flags a full name split into first and last fields in %s', (_place, path, source) => {
        expect(findingsOf('name', path, source)).toEqual(['Talis Grenmoor']);
    });

    it.each([
        "const avatar = 'http' + 's://avatars.imaginary-host.notatld/u/1';",
        "const avatar = 'https:' + '//' + 'avatars.imaginary-host.notatld/u/1';",
        "const avatar = 'https:' + '//' + host;",
        "const avatar = `https:${'//'}avatars.imaginary-host.notatld/u/1`;",
        "const avatar = ['https:', '', 'avatars.imaginary-host.notatld', 'u', '1'].join('/');",
    ])('flags a URL joined from literals: %s', (source) => {
        expect(findingsOf('url', avatarStory, source)).not.toEqual([]);
    });

    it('flags a name, an email and a handle joined from an array of literals', () => {
        expect(findingsOf('name', test, "const owner = ['Talis', 'Grenmoor'].join(' ');")).toEqual(['Talis Grenmoor']);
        expect(findingsOf('email', test, "const email = ['talis', 'mailhost.notatld'].join('@');")).toEqual(['mailhost.notatld']);
        expect(findingsOf('handle', test, "const handle = ['@sample', 'handle'].join('-');")).toEqual(['@sample-handle']);
    });

    it.each([
        ['JSX text with &nbsp;', story, 'const c = <p>Talis&nbsp;Grenmoor</p>;', 'Talis Grenmoor'],
        ['JSX text with &#160;', story, 'const c = <p>Talis&#160;Grenmoor</p>;', 'Talis Grenmoor'],
        ['JSX text with &apos;', story, 'const c = <p>Tamsin O&apos;Varrow</p>;', "Tamsin O'Varrow"],
        ['JSX text with &#x27;', story, 'const c = <p>Tamsin O&#x27;Varrow</p>;', "Tamsin O'Varrow"],
        ['JSX text with &rsquo;', story, 'const c = <p>Tamsin O&rsquo;Varrow</p>;', 'Tamsin O’Varrow'],
        ['a JSX attribute with &nbsp;', story, '<span title="Talis&nbsp;Grenmoor" />', 'Talis Grenmoor'],
        ['Markdown with &apos;', './components/docs/guide.md', 'Owner: Tamsin O&apos;Varrow', "Tamsin O'Varrow"],
        ['HTML with &nbsp;', './components/docs/page.html', '<meta name="author" content="Talis&nbsp;Grenmoor">', 'Talis Grenmoor'],
    ])('flags a name written with an HTML entity, in %s', (_place, path, source, name) => {
        expect(findingsOf('name', path, source)).toEqual([name]);
    });

    it('flags an email written with an HTML entity in JSX text', () => {
        expect(findingsOf('email', story, 'const c = <p>talis&#64;mailhost.notatld</p>;')).toEqual(['mailhost.notatld']);
    });

    it.each([
        ['a src with ??', '<img src={src ?? FALLBACK} />'],
        ['a src with ||', '<img src={src || FALLBACK} />'],
        ['a ternary branch in a src', '<img src={large ? LARGE_FACE : FALLBACK} />'],
        ["a template's ${…} in a src", '<img src={`${FALLBACK}?s=64`} />'],
        ['a CSS url() in a style', '<div style={{ backgroundImage: `url(${FALLBACK})` }} />'],
    ])('flags an image URL in component source given through %s', (_form, use) => {
        const source = `const FALLBACK = 'https://avatars.imaginary-host.notatld/u/1';\nconst A = ({ src, large }) => ${use};`;

        expect(findingsOf('url', './components/avatar.tsx', source)).toContain('https://avatars.imaginary-host.notatld/u/1');
    });

    it('reads an email whose domain only starts with a version number', () => {
        expect(findingsOf('email', test, "const e = 'talis@1.2.3.mailhost.notatld';")).toEqual(['1.2.3.mailhost.notatld']);
    });
    // Round 6
    it.each([
        ['JSX text', 'const c = (\n    <p>\n        Talis\n\n        Grenmoor\n    </p>\n);'],
        ['a string', "const owner = 'Talis\\n\\nGrenmoor';"],
    ])('flags a name that a blank line splits in %s, which a page shows as one space', (_place, source) => {
        expect(findingsOf('name', story, source)).toEqual(['Talis Grenmoor']);
    });

    it.each([
        ['&Eacute;', 'const c = <p>&Eacute;lodie Brassaint</p>;', 'Élodie Brassaint'],
        ['&euml;', 'const c = <p>Zo&euml; Thrandquist</p>;', 'Zoë Thrandquist'],
        ['&ensp;', 'const c = <p>Talis&ensp;Grenmoor</p>;', 'Talis Grenmoor'],
        ['&thinsp;', 'const c = <p>Talis&thinsp;Grenmoor</p>;', 'Talis Grenmoor'],
        ['&eacute; in a JSX attribute', '<span title="Ren&eacute; Grenmoor" />', 'René Grenmoor'],
        ['a zero-width space as an entity', 'const c = <p>Talis&#8203; Grenmoor</p>;', 'Talis Grenmoor'],
        ['a zero-width space', "const owner = 'Talis​ Grenmoor';", 'Talis Grenmoor'],
    ])('flags a name written with %s', (_form, source, name) => {
        expect(findingsOf('name', story, source)).toEqual([name]);
    });

    it('flags a name written with a legacy entity that has no semicolon, in HTML', () => {
        expect(findingsOf('name', './components/docs/page.html', '<p>Owner: Talis&nbspGrenmoor</p>')).toEqual(['Talis Grenmoor']);
    });

    it('flags an email written with &commat;', () => {
        expect(findingsOf('email', story, 'const c = <p>talis&commat;mailhost.notatld</p>;')).toEqual(['mailhost.notatld']);
    });

    it('flags a link written with &colon; and &sol;', () => {
        expect(findingsOf('url', avatarStory, 'const c = <p>See https&colon;&sol;&sol;docs.imaginary-host.notatld/x</p>;')).toEqual([
            'https://docs.imaginary-host.notatld/x',
        ]);
    });

    it.each([
        ['a typed constant', "const FALLBACK: string = 'https://avatars.imaginary-host.notatld/u/1';\nconst A = ({ src }) => <img src={src ?? FALLBACK} />;"],
        [
            'a src over several lines',
            "const LARGE_FACE = 'https://avatars.imaginary-host.notatld/u/2';\nconst SMALL_FACE = 'https://avatars.imaginary-host.notatld/u/3';\nconst A = ({ large }) => (\n    <img\n        src={\n            large\n                ? LARGE_FACE\n                : SMALL_FACE\n        }\n    />\n);",
        ],
        ["an SVG <image>'s href", "const FALLBACK = 'https://avatars.imaginary-host.notatld/u/1';\nconst A = () => <svg><image href={FALLBACK} /></svg>;"],
        ['a src joined from literals', "const A = () => <img src={'https://' + 'avatars.imaginary-host.notatld/u/1'} />;"],
        ['an avatarUrl key joined from literals', "export const user = { avatarUrl: 'https://' + 'avatars.imaginary-host.notatld/u/1' };"],
        ['an avatarUrl key joined with [….].join', "export const user = { avatarUrl: ['https:', '', 'avatars.imaginary-host.notatld', 'u', '1'].join('/') };"],
        ['a gravatarUrl key', "export const user = { gravatarUrl: 'https://avatars.imaginary-host.notatld/u/1' };"],
        ['a lower-case avatarurl key', "export const user = { avatarurl: 'https://avatars.imaginary-host.notatld/u/1' };"],
        ['a faviconUrl key', "export const site = { faviconUrl: 'https://avatars.imaginary-host.notatld/u/1' };"],
    ])('flags an image URL in component source given through %s', (_form, source) => {
        expect(findingsOf('url', './components/avatar.tsx', source)).not.toEqual([]);
    });

    it('passes the SVG namespace, but no other link at its host', () => {
        expect(findingsOf('url', './components/sample.svg', '<svg xmlns="http://www.w3.org/2000/svg"><rect /></svg>')).toEqual([]);
        expect(findingsOf('url', './components/avatar.tsx', 'const c = <svg xmlns="http://www.w3.org/2000/svg" />;')).toEqual([]);
        expect(findingsOf('url', './components/avatar.tsx', "const spec = 'https://www.w3.org/TR/SVG2/';")).toEqual(['https://www.w3.org/TR/SVG2/']);
    });

    it.each([
        ['gravatarUrl', "export const user = { gravatarUrl: 'https://example.com/u/1' };"],
        ['faviconUrl', "export const site = { faviconUrl: 'https://example.com/favicon' };"],
        ['avatarurl', "export const user = { avatarurl: 'https://example.com/u/1' };"],
    ])('reads %s as an image key, so an image there fails even at a reserved domain', (_key, source) => {
        expect(findingsOf('url', './components/avatar.tsx', source)).toHaveLength(1);
    });

    it('reads avatarurl as an image key in a JSON fixture', () => {
        expect(findingsOf('url', './components/grid/users.json', '[{"avatarurl":"https://example.com/u/1"}]')).toEqual(['https://example.com/u/1']);
    });

    it.each([
        'const avatar = `${location.protocol}//avatars.imaginary-host.notatld/u/1`;',
        'const avatar = `${scheme}://avatars.imaginary-host.notatld/u/1`;',
        'const help = `${location.protocol}//docs.imaginary-host.notatld/x`;',
    ])('flags a URL whose scheme is computed: %s', (source) => {
        expect(findingsOf('url', avatarStory, source)).not.toEqual([]);
    });

    it('passes a link with a computed scheme to a reserved domain', () => {
        expect(findingsOf('url', avatarStory, 'const help = `${location.protocol}//docs.example.com/x`;')).toEqual([]);
    });

    it.each([
        "const c = <img src={['https:', '', 'npm.pkg.github.com', 'face'].join('/')} />;",
        "const c = <img src={'https:/' + '/npm.pkg.github.com/face'} />;",
        "const c = <img src={'https:/' + '/example.com/face'} />;",
        "const user = { avatarUrl: ['https:', '', 'example.com', 'u', '1'].join('/') };",
    ])('flags an image at an allowed host joined from literals: %s', (source) => {
        expect(findingsOf('url', avatarStory, source)).not.toEqual([]);
    });

    it.each([
        ['Markdown', './components/docs/guide.md', 'Stories live in `src/*.stories.tsx`.\n\nAsk Talis Grenmoor first.\n\nTests live in `scripts/**/x.test.ts`.', 'Ask Talis Grenmoor'],
        ['HTML', './components/docs/page.html', '<p>Match src/* files.</p><p>Owner: Talis Grenmoor</p><p>Not lib/**/x.</p>', 'Talis Grenmoor'],
    ])('reads %s prose between two globs, as /* is no comment there', (_type, path, source, name) => {
        expect(findingsOf('name', path, source)).toEqual([name]);
    });

    it.each([
        ['a commented-out row', story, "// const rows = [{ name: 'Talis Grenmoor' }];\nconst rows = [];"],
        ['an @author tag', story, '/** @author Talis Grenmoor */\nconst rows = [];'],
        ['an @author line in a doc comment', story, '/**\n * Rows for the grid.\n * @author Talis Grenmoor\n */\nconst rows = [];'],
        ['a commented-out rule in a stylesheet', './components/grid/grid.css', "/* .owner::after { content: 'Talis Grenmoor'; } */"],
        ['quoted text in a Markdown comment', './components/docs/guide.md', '<!-- Owner: "Talis Grenmoor" -->'],
    ])('flags a name in %s', (_form, path, source) => {
        expect(findingsOf('name', path, source)).toEqual(['Talis Grenmoor']);
    });

    it("leaves a comment's prose unchecked, and reads no apostrophe as a quote", () => {
        expect(findingsOf('name', story, "// Ask Talis Grenmoor before you change the rows: it's their 'Created At' column.\nconst rows = [];")).toEqual([]);
    });

    it.each([
        ['a row of name parts', "const rows = [['Talis', 'Grenmoor', 'Admin']];"],
        ['[first, last].join with constants', "const first = 'Talis';\nconst last = 'Grenmoor';\nconst owner = [first, last].join(' ');"],
        ['a template with constants', "const first = 'Talis';\nconst last = 'Grenmoor';\nconst owner = `${first} ${last}`;"],
        ['+ with constants', "const first = 'Talis';\nconst last = 'Grenmoor';\nconst owner = first + ' ' + last;"],
        ['JSX text with a constant', "const first = 'Talis';\nconst c = <p>{first} Grenmoor</p>;"],
        ['an array joined after as const', "const owner = (['Talis', 'Grenmoor'] as const).join(' ');"],
    ])('flags a name given as %s', (_form, source) => {
        expect(findingsOf('name', story, source)).toEqual(['Talis Grenmoor']);
    });

    it('flags the name each row of a table starts with', () => {
        const source = "const rows = [\n    ['Talis', 'Grenmoor', 'Admin'],\n    ['Ilsa', 'Brandwyke', 'Viewer'],\n];";

        expect(findingsOf('name', story, source)).toEqual(['Talis Grenmoor', 'Ilsa Brandwyke']);
    });

    it('reads no name from neighbours in a flat array, rows of two shapes, a row that starts with a computed value, or a let', () => {
        const source = [
            "const days = ['Monday', 'Tuesday'];",
            "const mixed = [['Monday', 'Tuesday'], ['Wednesday']];",
            "const people = [[NAMES[0], 'Owner', 'Active']];",
            "let first = 'Talis';",
            "let last = 'Grenmoor';",
            "const owner = [first, last].join(' ');",
        ].join('\n');

        expect(findingsOf('name', story, source)).toEqual([]);
    });

    it('reads a same-file const in an avatar fallback', () => {
        expect(findingsOf('fallback', avatarStory, "const INITIALS = 'QX';\nconst c = <AvatarFallback>{INITIALS}</AvatarFallback>;")).toEqual(['QX']);
    });
});
