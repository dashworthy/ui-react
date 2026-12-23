import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { SAMPLE_LONG_NAME, SAMPLE_PEOPLE } from './sample-people';

/*
 * What this scan catches. It catches personal data written as literal text: in string, template and regex literals,
 * JSX text and data files, including literals joined with `+`, `${'…'}`, `{' '}` or `[…].join(…)`. A value computed at
 * run time from variables is out of its reach. These limits are accepted, each for its reason, and code review is the
 * guard for them:
 * - text joined across child JSX elements, as in `<b>First</b> Last`: joining it read 31 runs of button and cell
 *   labels on this branch as names;
 * - names in all capitals: an all-caps word reads the same as an acronym or a constant;
 * - "Last, First": a comma between two capitalised words is how a list or a label is written;
 * - a name as the local part of an address at a reserved domain: the address reaches no one, and a local part has no
 *   capitals or spaces to tell a name by;
 * - values built from variables at run time: only running the code shows them;
 * - names in comments, in TypeScript, stylesheets and markup alike: a comment is prose, and checking comments flagged 24
 *   runs in 20 files on this branch, each a product's or control's name, alone or after a sentence's first word, or a
 *   city in a time zone. Emails and image links in comments are still checked.
 */

// Every file under src and .storybook, listed from disk, so that dotfiles and dot-folders count too; only .DS_Store
// files and node_modules are skipped. This file skips itself, as its fixtures are invented and each would fail: the
// scan reads every story, and every test file under src and .storybook except this one. Storybook loads every
// ../src/**/*.stories.@(ts|tsx) (.storybook/main.ts). scripts/ and .github/ hold release tooling, and fall outside the
// scan.
// The path is taken from import.meta.url as a string: under jsdom, new URL('.', import.meta.url) resolves to an http URL.
const SRC = dirname(fileURLToPath(import.meta.url));

/** Every file under a folder, as a path from it with / between parts: dotfiles and dot-folders too, but no .DS_Store and nothing under node_modules. */
function filesUnder(root: string): string[] {
    return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
        if (!entry.isDirectory()) {
            // Finder writes a .DS_Store into any folder opened on a Mac; that folder metadata is never sample data.
            return entry.name === '.DS_Store' ? [] : [entry.name];
        }

        return entry.name === 'node_modules' ? [] : filesUnder(join(root, entry.name)).map((path) => `${entry.name}/${path}`);
    });
}

/** This file, which the scan skips. */
const SELF = `./${basename(fileURLToPath(import.meta.url))}`;

/** Every file on disk under src and .storybook but this one, as a path from this folder. */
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

/** Whitespace inside a name, holding at most one line break: a blank line ends a run. */
const SPACE = String.raw`(?:[^\S\n]+|[^\S\n]*\n[^\S\n]*)`;

/** What may sit between two words of a name: whitespace, and middle initials or lower-case particles. */
const GAP = String.raw`${SPACE}(?:(?:\p{Lu}\.|de|da|di|van|von|der|den|la|le|du|bin|al)${SPACE})*`;

/** Two or more capitalised words in a row, shaped like a full name. It may follow an opening quote, but not a letter, a hyphen or a word's own apostrophe. */
const FULL_NAME = new RegExp(String.raw`(?<![\p{L}\p{M}-])(?<![\p{L}\p{M}]['’])${WORD}(?:${GAP}${WORD})+`, 'gu');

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
    // Tests only
    'Updated At', // floating-filter-sidebar.test.tsx, datagrid-views.test.ts, saved-state.test.ts: a date column's header and its filter's field
    'Clear Created At', // floating-filter-sidebar.test.tsx: a filter's clear button
    'Clear Updated At', // floating-filter-sidebar.test.tsx: a filter's clear button
    'Accepted At', // chart-days.test.ts: a date range's field
    'Filter Name', // column-filter.test.tsx, managed-data-grid.advanced.test.tsx: a column's filter button
    'Filter Role', // managed-data-grid.advanced.test.tsx: a column's filter button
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
    // Stylesheets
    'Instrument Sans', // theme.css: a font family
    'Apple Color Emoji', // theme.css: a font family
    'Noto Color Emoji', // theme.css: a font family
];

/** The initials every avatar fallback in a story shows: Sample User's. */
const SAMPLE_INITIALS = ['SU'];

/** The alt text every avatar image in a story has. */
const SAMPLE_ALT = 'Sample User';

/**
 * Raster images that may sit under src or .storybook, each with a comment saying what it is. Never a photo of a
 * person: draw an SVG instead, as src/components/sample-avatar.svg does.
 */
const RASTER_ALLOWED: readonly string[] = [];

/** Hosts a story or test may link to that are not reserved example domains, each with every file that uses it. An image there still fails. */
const LINK_HOSTS = [
    'npm.pkg.github.com', // package-manifest.test.ts: the registry the package publishes to, and its .npmrc token line
];

/**
 * A URL, with its host: http(s) in any case, or protocol-relative after a quote, a ( or an =. A browser reads a backslash
 * in a URL as a slash, so the slashes after the scheme may be backslashes, and a backslash ends the host.
 */
const URL_PATTERN = /(?:\bhttps?:[/\\]{2,}|(?<=['"`(=]\s*)\/\/)(\[[^\]\s]*\]|[^\s/\\'"`()<>?#:]+)[^\s'"`)<>]*/gi;

/** A URL that names an image file. */
const IMAGE_FILE = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|bmp)(?:[?#]|$)/i;

/** Source that ends where an image's URL starts: a src, srcSet or poster, a CSS url(), or an SVG <image>'s href. */
const IMAGE_POSITION = /(?:\b(?:src|srcSet|poster)['"]?\s*[=:]\s*\{?\s*['"`]|\burl\(\s*['"]?|<image\b[^>]*\bhref\s*=\s*\{?\s*['"`])$/i;

/** Source that ends where a URL starts, as the value of a named constant or key, with that name. */
const NAMED_VALUE = /([A-Za-z_$][\w$-]*)['"]?\s*[:=]\s*\{?\s*['"`]$/;

/** A word of a name that names an image. */
const IMAGE_WORD = /^(?:avatar|image|img|photo|picture|logo|icon)s?$/i;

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

/** The named HTML entities a name, link or address may be written with. */
const ENTITIES: Record<string, string> = { nbsp: '\u00a0', apos: "'", rsquo: '’', lsquo: '‘', amp: '&', quot: '"', lt: '<', gt: '>' };

/** Text with its HTML entities decoded: the named ones above, and decimal and hex ones. */
const decodeEntities = (text: string) =>
    text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (entity, decimal?: string, hex?: string, name?: string) => {
        const point = decimal ? Number(decimal) : hex ? parseInt(hex, 16) : undefined;

        if (point !== undefined) {
            return point <= 0x10ffff ? String.fromCodePoint(point) : entity;
        }

        return ENTITIES[name!.toLowerCase()] ?? entity;
    });

/** A stylesheet's or markup's comments, each made a blank line, so that a run of words ends there. */
const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '\n\n');

/** A domain reserved for examples (RFC 2606, RFC 6761): example.com, .org and .net and their subdomains, or a .test, .example, .invalid or .localhost one. */
const isReservedDomain = (domain: string) =>
    /^(?:(?:.+\.)?example\.(?:com|org|net)|.+\.(?:test|example|invalid|localhost))$/i.test(domain);

/** This machine: localhost itself, a 127.0.0.0/8 address or [::1]. */
const isLoopback = (host: string) => /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(host);

/** A host a story or test may link to: a reserved example domain, or one LINK_HOSTS lists. */
const isLinkHost = (host: string) => isReservedDomain(host) || LINK_HOSTS.includes(host.toLowerCase());

type Kind = 'name' | 'url' | 'handle' | 'email' | 'fallback' | 'alt' | 'raster';
type Category = 'story' | 'test' | 'source' | 'raster';

const categoryOf = (path: string): Category =>
    RASTER.test(path) ? 'raster' : /\.stories\.tsx?$/.test(path) ? 'story' : /\.test\.tsx?$/.test(path) ? 'test' : 'source';

/**
 * Stories and tests are checked for names, links, images, handles and emails, and stories for their avatars too.
 * Everything else, component source, fixture modules, test helpers, data files and the Storybook config, is checked for
 * names, images and emails. A raster image is checked for its place on the allow-list.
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

/** The text of [literal, …].join(literal?) when every part is a literal, or undefined. */
function literalJoin(node: ts.Node): string | undefined {
    if (
        !ts.isCallExpression(node) ||
        !ts.isPropertyAccessExpression(node.expression) ||
        node.expression.name.text !== 'join' ||
        !ts.isArrayLiteralExpression(node.expression.expression) ||
        node.arguments.length > 1
    ) {
        return undefined;
    }

    const items = node.expression.expression.elements.map(joinedText);
    const separator = node.arguments.length === 1 ? joinedText(node.arguments[0]) : ',';

    return separator !== undefined && items.every((item) => item !== undefined) ? items.join(separator) : undefined;
}

/** A + chain's or a template's parts, in order: each literal's text, and each other expression as a node. */
function partsOf(node: ts.Node): Array<string | ts.Node> {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        return [node.text];
    }

    if (ts.isParenthesizedExpression(node)) {
        return partsOf(node.expression);
    }

    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        return [...partsOf(node.left), ...partsOf(node.right)];
    }

    if (ts.isTemplateExpression(node)) {
        return [node.head.text, ...node.templateSpans.flatMap((span) => [...partsOf(span.expression), span.literal.text])];
    }

    const joined = literalJoin(node);

    return joined === undefined ? [node] : [joined];
}

/** The text of an expression made only of literals, joined with +, ${…} or [….join(…)], or undefined if any part is computed. */
function joinedText(node: ts.Node): string | undefined {
    const parts = partsOf(node);

    return parts.every((part) => typeof part === 'string') ? parts.join('') : undefined;
}

/** Each full name an object's fields hold split in two, as a first and a last part, joined with a space. */
function splitNames(fields: ReadonlyArray<readonly [string, string]>): string[] {
    return NAME_PARTS.flatMap(([firstKey, lastKey]) => {
        const first = fields.find(([key]) => firstKey.test(key))?.[1];
        const last = fields.find(([key]) => lastKey.test(key))?.[1];

        return first !== undefined && last !== undefined ? [`${first} ${last}`] : [];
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

/**
 * The texts of a file. In TypeScript: each string, template and regex literal and each run of JSX text, with adjacent
 * literals joined ('a' + 'b', `${'a'}b`, ['a', 'b'].join(' '), and JSX text with {' '}), and each name an object splits
 * into first and last fields. A computed part, or a child element, ends a run. JSX text and attributes have their HTML
 * entities decoded. In JSON: its strings, and its split names. In any other file: its whole text, without comments.
 */
function textsOf(path: string, source: string): string[] {
    if (!SCRIPT.test(path)) {
        return path.endsWith('.json') ? jsonTexts(source) : [stripComments(source)];
    }

    const texts: string[] = [];
    const pushRuns = (parts: Array<string | ts.Node>) => {
        let run: string[] = [];
        const flush = () => {
            if (run.join('') !== '') {
                texts.push(run.join(''));
            }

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
            return [decodeEntities(child.text)];
        }

        if (ts.isJsxExpression(child)) {
            const text = child.expression ? joinedText(child.expression) : '';

            return text === undefined ? [child] : [text];
        }

        return [child];
    };
    const visit = (node: ts.Node): void => {
        const joined = literalJoin(node);

        if ((ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) || ts.isTemplateExpression(node)) {
            pushRuns(partsOf(node));
        } else if (joined !== undefined) {
            texts.push(joined);
        } else if (ts.isJsxElement(node)) {
            visit(node.openingElement);
            pushRuns(node.children.flatMap(childParts));
            visit(node.closingElement);
        } else if (ts.isJsxFragment(node)) {
            pushRuns(node.children.flatMap(childParts));
        } else if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) {
            texts.push(ts.isJsxText(node) || ts.isJsxAttribute(node.parent) ? decodeEntities(node.text) : node.text);
        } else if (ts.isRegularExpressionLiteral(node)) {
            texts.push(node.text.slice(1, node.text.lastIndexOf('/')));
        } else {
            if (ts.isObjectLiteralExpression(node)) {
                texts.push(...splitNames(fieldsOf(node)));
            }

            ts.forEachChild(node, visit);
        }
    };

    visit(parse(path, source));

    return texts;
}

/** An object literal's fields whose key and value are both literal text. */
function fieldsOf(node: ts.ObjectLiteralExpression): Array<readonly [string, string]> {
    return node.properties.flatMap((property) => {
        if (!ts.isPropertyAssignment(property) || !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) {
            return [];
        }

        const value = joinedText(property.initializer);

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
function childrenText(children: ts.NodeArray<ts.JsxChild>): string | undefined {
    const parts = children.map((child) =>
        ts.isJsxText(child)
            ? decodeEntities(child.text)
            : ts.isJsxExpression(child)
              ? child.expression
                  ? joinedText(child.expression)
                  : ''
              : undefined,
    );

    return parts.every((part) => part !== undefined) ? parts.join('') : undefined;
}

/** The literal values an element's alt takes, as an attribute or in a spread object. A computed alt is skipped. */
function altsOf(attributes: ts.JsxAttributes): string[] {
    return attributes.properties
        .flatMap((property): Array<string | undefined> => {
            if (ts.isJsxAttribute(property) && property.name.getText() === 'alt') {
                const value = property.initializer;

                if (value && ts.isStringLiteral(value)) {
                    return [decodeEntities(value.text)];
                }

                return [value && ts.isJsxExpression(value) && value.expression ? joinedText(value.expression) : undefined];
            }

            if (ts.isJsxSpreadAttribute(property) && ts.isObjectLiteralExpression(property.expression)) {
                return property.expression.properties
                    .filter((item): item is ts.PropertyAssignment => ts.isPropertyAssignment(item) && item.name.getText() === 'alt')
                    .map((item) => joinedText(item.initializer));
            }

            return [];
        })
        .filter((alt): alt is string => alt !== undefined);
}

/** The words of a camelCase, PascalCase, snake_case, kebab-case or CONSTANT_CASE name. */
const wordsOf = (name: string) => name.split(/[-_$]+|(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/).filter(Boolean);

/**
 * Whether a URL in source is an image: a word of its key or constant names one, as logo does in logoUrl and logo-src
 * but not in logoutUrl, or the file gives that constant anywhere in a src, srcSet or poster, or in a CSS url(…).
 */
function isImageInSource(before: string, text: string): boolean {
    const name = NAMED_VALUE.exec(before)?.[1];

    if (name === undefined) {
        return false;
    }

    if (wordsOf(name).some((word) => IMAGE_WORD.test(word))) {
        return true;
    }

    const constant = name.replace(/\$/g, '\\$');

    return (
        /^[A-Za-z_$][\w$]*$/.test(name) &&
        new RegExp(String.raw`\b(?:src|srcSet|poster)['"]?\s*[=:]\s*\{?[^};,\n]*\b${constant}\b|\burl\([^)]*\b${constant}\b`).test(text)
    );
}

/** What a check finds in a file: each name, URL, handle, domain, initials, alt or image it fails on. */
function findingsOf(kind: Kind, path: string, source: string): string[] {
    const category = categoryOf(path);
    const people: readonly string[] = [...SAMPLE_PEOPLE, SAMPLE_LONG_NAME];
    const text = ENTITY_FILE.test(path) ? decodeEntities(source) : source;
    // A script's texts joined from literals, which the URL and email checks read as well as its source.
    const joined = () => (SCRIPT.test(path) ? textsOf(path, text) : []);

    switch (kind) {
        case 'name':
            return textsOf(path, text)
                .flatMap((each) => [...each.matchAll(FULL_NAME)].map((match) => match[0].replace(/\s+/gu, ' ')))
                .filter((name) => !people.includes(name) && !LABELS.includes(name));
        case 'url': {
            // An image, remote or inline, fails wherever it is. In a story or test, so does a link to any host but a
            // reserved example domain or one LINK_HOSTS lists, unless it sits in a comment. This machine's own address
            // passes anywhere.
            const comments = category === 'source' ? [] : commentsOf(path, text);
            const inComment = (index: number) => comments.some(([start, end]) => start <= index && index < end);
            const remote = [...text.matchAll(URL_PATTERN)]
                .filter((match) => {
                    const [url, host] = match;
                    const before = text.slice(Math.max(0, match.index - 200), match.index);
                    const image = IMAGE_FILE.test(url) || IMAGE_POSITION.test(before) || (category === 'source' && isImageInSource(before, text));

                    if (isLoopback(host)) {
                        return false;
                    }

                    return image || (category !== 'source' && !inComment(match.index) && !isLinkHost(host));
                })
                .map(([url]) => url);
            const texts = joined();
            // A URL joined from literals, as in 'http' + 's://…' or [….].join('/').
            const built = texts
                .flatMap((each) => [...each.matchAll(URL_PATTERN)])
                .filter(([url, host]) => !isLoopback(host) && (IMAGE_FILE.test(url) || (category !== 'source' && !isLinkHost(host))))
                .map(([url]) => url);
            const inline = [text, ...texts].flatMap((each) => [...each.matchAll(DATA_IMAGE)].map(([data]) => data));
            // A URL built from parts, as in 'https://' + host.
            const parts = category === 'source' ? [] : [...literalsOf(path, text), ...texts].filter((literal) => literal.endsWith('://'));

            return [...new Set([...remote, ...built, ...inline, ...parts])];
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
            return [...new Set([text, ...joined()].flatMap((each) => [...each.matchAll(EMAIL)].map((match) => match[1])))].filter(
                (domain) => !isReservedDomain(domain) && !VERSION.test(domain),
            );
        case 'fallback':
            // Initials computed in {…} are skipped: the names and handles they come from are checked where they are written.
            return elementsOf(path, text, 'AvatarFallback')
                .flatMap(({ children }) => (children ? [childrenText(children)] : []))
                .filter((each): each is string => each !== undefined)
                .map((each) => each.trim())
                .filter((each) => !SAMPLE_INITIALS.includes(each));
        case 'alt':
            return elementsOf(path, text, 'AvatarImage')
                .flatMap(({ attributes }) => altsOf(attributes))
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

it('reads every file on disk under src and .storybook, dotfiles too', () => {
    expect(onDisk.filter((path) => !(path in scanned))).toEqual([]);
});

it('lists a dotfile and a file in a dot-folder, but nothing under node_modules', () => {
    const root = mkdtempSync(join(tmpdir(), 'sample-data-'));

    try {
        mkdirSync(join(root, '.fixtures'));
        mkdirSync(join(root, 'node_modules', 'pkg'), { recursive: true });
        writeFileSync(join(root, '.face.jpg'), '');
        writeFileSync(join(root, '.fixtures', 'rows.json'), '[]');
        writeFileSync(join(root, 'node_modules', 'pkg', 'index.js'), '');
        writeFileSync(join(root, 'rows.ts'), '');

        expect(filesUnder(root).sort()).toEqual(['.face.jpg', '.fixtures/rows.json', 'rows.ts']);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

it('does not list a .DS_Store, but lists a dotfile beside it', () => {
    const root = mkdtempSync(join(tmpdir(), 'sample-data-'));

    try {
        writeFileSync(join(root, '.DS_Store'), '');
        writeFileSync(join(root, '.hidden.json'), '{}');

        expect(filesUnder(root)).toEqual(['.hidden.json']);
    } finally {
        rmSync(root, { recursive: true, force: true });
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

    it('passes a link in component source, but not a remote image', () => {
        const source = "const help = 'https://docs.imaginary-host.notatld/avatar';\nconst face = 'https://cdn.imaginary-host.notatld/face.png';";

        expect(findingsOf('url', './components/avatar.tsx', source)).toEqual(['https://cdn.imaginary-host.notatld/face.png']);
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

    it('reads logo as an image key in logoUrl and logo-src', () => {
        expect(findingsOf('url', './components/avatar.tsx', "const brand = { logoUrl: 'https://cdn.imaginary-host.notatld/brand' };")).toHaveLength(1);
        expect(findingsOf('url', './components/avatar.tsx', "const brand = { 'logo-src': 'https://cdn.imaginary-host.notatld/brand' };")).toHaveLength(1);
    });

    it('does not read logo in logoutUrl as an image key', () => {
        expect(findingsOf('url', './components/avatar.tsx', "const logoutUrl = 'https://auth.imaginary-host.notatld/logout';")).toEqual([]);
    });

    it.each([
        ['Markdown', './components/docs/guide.md', '## Getting Started\n\nPass a sample adapter to the grid.', ['Getting Started']],
        ['MDX', './components/docs/tokens.mdx', '# Color Palette\n\nThe Design Tokens set each colour.', ['Color Palette', 'The Design Tokens']],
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

        expect(findingsOf('url', './components/avatar.tsx', source)).toEqual(['https://avatars.imaginary-host.notatld/u/1']);
    });

    it('reads an email whose domain only starts with a version number', () => {
        expect(findingsOf('email', test, "const e = 'talis@1.2.3.mailhost.notatld';")).toEqual(['1.2.3.mailhost.notatld']);
    });
});
