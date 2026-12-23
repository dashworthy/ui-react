/// <reference types="vite/client" />

import { readFileSync } from 'node:fs';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { SAMPLE_LONG_NAME, SAMPLE_PEOPLE } from './sample-people';

/*
 * What this scan catches. It catches personal data written as literal text: in string, template and regex literals,
 * JSX text and data files, including literals joined with `+`, `${'…'}` or `{' '}`. A value computed at run time from
 * variables is out of its reach. These limits are accepted, each for its reason, and code review is the guard for them:
 * - text joined across child JSX elements, as in `<b>First</b> Last`: joining it read 31 runs of button and cell
 *   labels on this branch as names;
 * - names in all capitals: an all-caps word reads the same as an acronym or a constant;
 * - "Last, First": a comma between two capitalised words is how a list or a label is written;
 * - a name as the local part of an address at a reserved domain: the address reaches no one, and a local part has no
 *   capitals or spaces to tell a name by;
 * - values built from variables at run time: only running the code shows them;
 * - names in a TypeScript file's comments: a comment is prose, and checking it flagged 17 runs in 15 files on this
 *   branch, each a sentence's first word before a control's name, a city in a time zone or a product's name. Emails in
 *   comments are still checked.
 */

// Each file under src and .storybook, as written. Storybook loads every ../src/**/*.stories.@(ts|tsx) (.storybook/main.ts).
// Vite leaves the file that calls import.meta.glob out of its matches, so this file cannot scan itself: the scan reads
// every test file except this one, whose fixtures are invented.
const stories = import.meta.glob<string>('./**/*.stories.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
const tests = import.meta.glob<string>('./**/*.test.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
const sources = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.stories.{ts,tsx}', '!./**/*.test.{ts,tsx}'], {
    query: '?raw',
    import: 'default',
    eager: true,
});
const storybook = import.meta.glob<string>('../.storybook/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
/** Data files, stylesheets, markup and docs, read from disk: Vitest hands over a stylesheet's ?raw import as an empty string. */
const documents = Object.fromEntries(
    Object.keys(import.meta.glob(['./**/*.{json,css,svg,html,md,mdx}', '../.storybook/**/*.{json,css,svg,html,md,mdx}'])).map((path) => [
        path,
        readFileSync(new URL(path, import.meta.url), 'utf8'),
    ]),
);
/** Raster images, by path alone: none may sit here unless RASTER_ALLOWED lists it. */
const rasters = import.meta.glob([
    './**/*.{png,jpg,jpeg,gif,webp,avif,PNG,JPG,JPEG,GIF,WEBP,AVIF}',
    '../.storybook/**/*.{png,jpg,jpeg,gif,webp,avif,PNG,JPG,JPEG,GIF,WEBP,AVIF}',
]);
/** Every file under src and .storybook, by path alone, to show that each is read. */
const everything = import.meta.glob(['./**/*', '../.storybook/**/*']);

/** Every file the checks read, with its source. A raster image's source is empty: only its path is checked. */
const scanned: Record<string, string> = {
    ...stories,
    ...tests,
    ...sources,
    ...storybook,
    ...documents,
    ...Object.fromEntries(Object.keys(rasters).map((path) => [path, ''])),
};

/** A prefix of a capitalised word: Mc, Mac, De, Di, Da, Du, La, Le, Van, Von, Fitz, or a capital and an apostrophe. */
const PREFIX = String.raw`(?:Mc|Mac|De|Di|Da|Du|La|Le|Van|Von|Fitz|\p{Lu}['’])?`;

/** A capitalised word, accented letters included, with a prefix and hyphens. */
const WORD = String.raw`${PREFIX}\p{Lu}[\p{Ll}\p{M}]+(?:-${PREFIX}\p{Lu}[\p{Ll}\p{M}]+)*(?![\p{L}\p{M}])`;

/** What may sit between two words of a name: any whitespace, line breaks included, and middle initials or lower-case particles. */
const GAP = String.raw`\s+(?:(?:\p{Lu}\.|de|da|di|van|von|der|den|la|le|du|bin|al)\s+)*`;

/** Two or more capitalised words in a row, shaped like a full name. It may follow an opening quote, but not a letter, a hyphen or a word's own apostrophe. */
const FULL_NAME = new RegExp(String.raw`(?<![\p{L}\p{M}-])(?<![\p{L}\p{M}]['’])${WORD}(?:${GAP}${WORD})+`, 'gu');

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

/** A raster image file. */
const RASTER = /\.(?:png|jpe?g|gif|webp|avif)$/i;

/**
 * A URL, with its host: http(s) in any case, or protocol-relative after a quote, a ( or an =. A browser reads a backslash
 * in a URL as a slash, so the slashes after the scheme may be backslashes, and a backslash ends the host.
 */
const URL_PATTERN = /(?:\bhttps?:[/\\]{2,}|(?<=['"`(=]\s*)\/\/)(\[[^\]\s]*\]|[^\s/\\'"`()<>?#:]+)[^\s'"`)<>]*/gi;

/** A URL that names an image file. */
const IMAGE_FILE = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|bmp)(?:[?#]|$)/i;

/** Source that ends where an image's URL starts: a src, srcSet or poster, a CSS url(), or an SVG <image>'s href. */
const IMAGE_POSITION = /(?:\b(?:src|srcSet|poster)['"]?\s*[=:]\s*\{?\s*['"`]|\burl\(\s*['"]?|<image\b[^>]*\bhref\s*=\s*\{?\s*['"`])$/i;

/** Source that ends where a URL starts, as the value of a key or variable that names an image. */
const IMAGE_KEY = /(?:avatar|image|img|photo|picture|logo|icon)\w*['"]?\s*[:=]\s*\{?\s*['"`]$/i;

/** Source that ends where a URL starts, as the value of a named constant or key. */
const NAMED_VALUE = /\b([A-Za-z_$][\w$]*)['"]?\s*[:=]\s*['"`]$/;

/** An inline raster image. An inline SVG, data:image/svg+xml, is drawn, not a photo. */
const DATA_IMAGE = /data:image\/(?:png|jpe?g|gif|webp|avif)\b/gi;

/** A handle given as alt text, in JSX (alt="@…") or object form (alt: '@…'). */
const HANDLE_ALT = /\balt['"]?\s*[:=]\s*\{?\s*['"`](@[^'"`]*)/g;

/** A text that is only a handle. */
const HANDLE = /^@[A-Za-z0-9_-]{1,39}$/;

/** An email address's domain, ending in a TLD of two or more letters: after a name, after the } that ends a template's ${…}, or after a quote, as in first + '@domain'. */
const EMAIL = /(?:[A-Za-z0-9._%+}-]|['"`])@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b/g;

/** A version number, as a package's prerelease tag after its @ starts with one. */
const VERSION = /^\d+\.\d+\.\d+/;

/** A domain reserved for examples (RFC 2606, RFC 6761): example.com, .org and .net and their subdomains, or a .test, .example, .invalid or .localhost one. */
const isReservedDomain = (domain: string) =>
    /^(?:(?:.+\.)?example\.(?:com|org|net)|.+\.(?:test|example|invalid|localhost))$/i.test(domain);

/** This machine: localhost itself, a 127.0.0.0/8 address or [::1]. */
const isLoopback = (host: string) => /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(host);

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

    return [node];
}

/** The text of an expression made only of literals, joined with + or ${…}, or undefined if any part is computed. */
function joinedText(node: ts.Node): string | undefined {
    const parts = partsOf(node);

    return parts.every((part) => typeof part === 'string') ? parts.join('') : undefined;
}

/** The strings in a JSON file, keys and values, or the whole text if it does not parse. */
function jsonTexts(source: string): string[] {
    const strings: string[] = [];
    const collect = (value: unknown): void => {
        if (typeof value === 'string') {
            strings.push(value);
        } else if (value && typeof value === 'object') {
            for (const [key, item] of Object.entries(value)) {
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
 * literals joined ('a' + 'b', `${'a'}b`, and JSX text with {' '}). A computed part, or a child element, ends a run.
 * In JSON: its strings. In any other file: its whole text.
 */
function textsOf(path: string, source: string): string[] {
    if (!SCRIPT.test(path)) {
        return path.endsWith('.json') ? jsonTexts(source) : [source];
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
            return [child.text];
        }

        if (ts.isJsxExpression(child)) {
            const text = child.expression ? joinedText(child.expression) : '';

            return text === undefined ? [child] : [text];
        }

        return [child];
    };
    const visit = (node: ts.Node): void => {
        if ((ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) || ts.isTemplateExpression(node)) {
            pushRuns(partsOf(node));
        } else if (ts.isJsxElement(node)) {
            visit(node.openingElement);
            pushRuns(node.children.flatMap(childParts));
            visit(node.closingElement);
        } else if (ts.isJsxFragment(node)) {
            pushRuns(node.children.flatMap(childParts));
        } else if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) {
            texts.push(node.text);
        } else if (ts.isRegularExpressionLiteral(node)) {
            texts.push(node.text.slice(1, node.text.lastIndexOf('/')));
        } else {
            ts.forEachChild(node, visit);
        }
    };

    visit(parse(path, source));

    return texts;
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

/** The literal text of an element's children, or undefined if a child is computed or an element. */
function childrenText(children: ts.NodeArray<ts.JsxChild>): string | undefined {
    const parts = children.map((child) =>
        ts.isJsxText(child) ? child.text : ts.isJsxExpression(child) ? (child.expression ? joinedText(child.expression) : '') : undefined,
    );

    return parts.every((part) => part !== undefined) ? parts.join('') : undefined;
}

/** The literal values an element's alt takes, as an attribute or in a spread object. A computed alt is skipped. */
function altsOf(attributes: ts.JsxAttributes): string[] {
    return attributes.properties.flatMap((property): Array<string | undefined> => {
        if (ts.isJsxAttribute(property) && property.name.getText() === 'alt') {
            const value = property.initializer;

            return [value && (ts.isStringLiteral(value) ? value.text : ts.isJsxExpression(value) && value.expression ? joinedText(value.expression) : undefined)];
        }

        if (ts.isJsxSpreadAttribute(property) && ts.isObjectLiteralExpression(property.expression)) {
            return property.expression.properties
                .filter((item): item is ts.PropertyAssignment => ts.isPropertyAssignment(item) && item.name.getText() === 'alt')
                .map((item) => joinedText(item.initializer));
        }

        return [];
    }).filter((alt): alt is string => alt !== undefined);
}

/** Whether a URL in source is an image: its key or variable names one, or the file later gives that variable as a src. */
function isImageInSource(before: string, text: string): boolean {
    const name = NAMED_VALUE.exec(before)?.[1];

    return IMAGE_KEY.test(before) || (name !== undefined && new RegExp(String.raw`\b(?:src|srcSet|poster)['"]?\s*[=:]\s*\{?\s*${name.replace(/\$/g, '\\$')}\b`).test(text));
}

/** What a check finds in a file: each name, URL, handle, domain, initials, alt or image it fails on. */
function findingsOf(kind: Kind, path: string, source: string): string[] {
    const category = categoryOf(path);
    const people: readonly string[] = [...SAMPLE_PEOPLE, SAMPLE_LONG_NAME];

    switch (kind) {
        case 'name':
            return textsOf(path, source)
                .flatMap((text) => [...text.matchAll(FULL_NAME)].map((match) => match[0].replace(/\s+/gu, ' ')))
                .filter((name) => !people.includes(name) && !LABELS.includes(name));
        case 'url': {
            // An image, remote or inline, fails wherever it is. In a story or test, so does a link to any host but a
            // reserved example domain, unless it sits in a comment. This machine's own address passes anywhere.
            const comments = category === 'source' ? [] : commentsOf(path, source);
            const inComment = (index: number) => comments.some(([start, end]) => start <= index && index < end);
            const remote = [...source.matchAll(URL_PATTERN)]
                .filter((match) => {
                    const [url, host] = match;
                    const before = source.slice(Math.max(0, match.index - 200), match.index);
                    const image = IMAGE_FILE.test(url) || IMAGE_POSITION.test(before) || (category === 'source' && isImageInSource(before, source));

                    if (isLoopback(host)) {
                        return false;
                    }

                    return image || (category !== 'source' && !inComment(match.index) && !isReservedDomain(host));
                })
                .map(([url]) => url);
            const inline = [...source.matchAll(DATA_IMAGE)].map(([data]) => data);
            // A URL built from parts, as in 'https://' + host.
            const parts = category === 'source' ? [] : literalsOf(path, source).filter((literal) => literal.endsWith('://'));

            return [...remote, ...inline, ...parts];
        }
        case 'handle':
            return [
                ...new Set([
                    ...[...source.matchAll(HANDLE_ALT)].map((match) => match[1]),
                    ...textsOf(path, source)
                        .map((text) => text.trim())
                        .filter((text) => HANDLE.test(text)),
                ]),
            ];
        case 'email':
            return [...source.matchAll(EMAIL)].map((match) => match[1]).filter((domain) => !isReservedDomain(domain) && !VERSION.test(domain));
        case 'fallback':
            // Initials computed in {…} are skipped: the names and handles they come from are checked where they are written.
            return elementsOf(path, source, 'AvatarFallback')
                .flatMap(({ children }) => (children ? [childrenText(children)] : []))
                .filter((text): text is string => text !== undefined)
                .map((text) => text.trim())
                .filter((text) => !SAMPLE_INITIALS.includes(text));
        case 'alt':
            return elementsOf(path, source, 'AvatarImage')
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

/** The stories modules on this branch when this check was written: the stories glob must find at least these. */
const STORY_MODULES = 33;

it('finds every kind of file it scans', () => {
    expect(Object.keys(stories).length, 'stories').toBeGreaterThanOrEqual(STORY_MODULES);
    expect(Object.keys(tests).length, 'tests').toBeGreaterThan(0);
    expect(Object.keys(sources).length, 'component source').toBeGreaterThan(0);
    expect(Object.keys(storybook).length, 'Storybook config').toBeGreaterThan(0);
    expect(Object.keys(documents).length, 'data files and stylesheets').toBeGreaterThan(0);
});

it('reads every file under src and .storybook', () => {
    expect(Object.keys(everything).filter((path) => !(path in scanned))).toEqual([]);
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
        expect(findingsOf('url', avatarStory, String.raw`const avatar = 'https://avatars.imaginary-host.notatld\\u.example.com';`)).toHaveLength(1);
    });

    it.each([
        ['joined with literals', "const avatar = 'https://' + 'avatars.imaginary-host.notatld' + '/u/4242';"],
        ['joined with a variable', "const avatar = 'https://' + host + '/u/4242';"],
    ])('flags a URL built from parts, %s', (_form, source) => {
        expect(findingsOf('url', avatarStory, source)).toEqual(['https://']);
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
});
