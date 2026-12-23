/// <reference types="vite/client" />

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { SAMPLE_PEOPLE } from './sample-people';

// Each file's source, as written. Storybook loads every ../src/**/*.stories.@(ts|tsx) (.storybook/main.ts).
const stories = import.meta.glob<string>('./**/*.stories.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
const tests = import.meta.glob<string>('./**/*.test.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
const sources = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.stories.{ts,tsx}', '!./**/*.test.{ts,tsx}'], {
    query: '?raw',
    import: 'default',
    eager: true,
});
const storybook = import.meta.glob<string>('../.storybook/**/*', { query: '?raw', import: 'default', eager: true });

/** A capitalised word: Mc, Mac, O' and other apostrophes, and hyphens included. */
const WORD = String.raw`(?:Mc|Mac|[A-Z]['’])?[A-Z][a-z]+(?:-(?:Mc|Mac|[A-Z]['’])?[A-Z][a-z]+)*(?![A-Za-z])`;

/** Two or more capitalised words in a row, shaped like a full name. */
const FULL_NAME = new RegExp(String.raw`(?<![A-Za-z'’-])${WORD}(?:[  ]+${WORD})+`, 'g');

/** UI labels shaped like a full name, each with where it is used. Add one here only when it is not a person's name. */
const LABELS = [
    // Stories, and the tests of the same components
    'Sample User', // avatar.stories.tsx and dialog.stories.tsx: the sample user's alt text and name
    'My Account', // dropdown-menu.stories.tsx: a menu label
    'Created At', // the grid stories and tests: a date column's header
    // Tests only
    'Updated At', // floating-filter-sidebar.test.tsx, saved-state.test.ts: a date column's header and its filter's field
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
    'New Signups', // chart-widget.test.tsx: a dataset's header
    'Free Tier', // chart-widget.test.tsx: a chart label
    'Monthly Active', // chart-config-key.test.ts: a dataset's header
    'My Tenants', // datagrid-widget.test.tsx: a widget's name
    'Total Tenants', // metric-widget.test.tsx: a widget's name
    'Tenant Count', // metric-widget.test.tsx: a widget's name
    'Mon Monday', // cell-format.test.ts: a formatted date's weekday tokens
];

/** The initials every avatar fallback in a story shows: Sample User's. */
const SAMPLE_INITIALS = ['SU'];

/** An http(s) URL, with its host. */
const URL = /https?:\/\/([^\s/'"`)<>?#:]+)[^\s'"`)<>]*/g;

/** A URL that names an image file. */
const IMAGE_FILE = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|bmp)(?:[?#]|$)/i;

/** Source that ends where an image's URL starts: a src, srcSet or poster, or a CSS url(). */
const IMAGE_POSITION = /(?:\b(?:src|srcSet|poster)['"]?\s*[=:]\s*\{?\s*['"`]|\burl\(\s*['"]?)$/;

/** A handle given as alt text, in JSX (alt="@…") or object form (alt: '@…'). */
const HANDLE_ALT = /\balt['"]?\s*[:=]\s*\{?\s*['"`](@[^'"`]*)/g;

/** An email address's domain, after a name or after the } that ends a template's ${…}. */
const EMAIL = /[A-Za-z0-9._%+}-]@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b/g;

/** The text an avatar fallback shows. */
const AVATAR_FALLBACK = /<AvatarFallback\b[^>]*>([^<]*)<\/AvatarFallback>/g;

/** A domain reserved for examples (RFC 2606, RFC 6761): example.com, .org and .net and their subdomains, or a .test, .example, .invalid or .localhost one. */
const isReservedDomain = (domain: string) =>
    /^(?:(?:.+\.)?example\.(?:com|org|net)|.+\.(?:test|example|invalid|localhost))$/i.test(domain);

type Kind = 'name' | 'url' | 'handle' | 'email' | 'fallback';
type Category = 'story' | 'test' | 'source';

const categoryOf = (path: string): Category =>
    /\.stories\.tsx?$/.test(path) ? 'story' : /\.test\.tsx?$/.test(path) ? 'test' : 'source';

/** Stories and tests are checked for names, images and emails; component source and the Storybook config for emails and remote images. */
const CHECKS: Record<Category, Kind[]> = {
    story: ['name', 'url', 'handle', 'email', 'fallback'],
    test: ['name', 'url', 'handle', 'email'],
    source: ['url', 'email'],
};

/** The text of every string literal, template literal and JSX text in a TypeScript file. */
function textsOf(path: string, source: string): string[] {
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, false, path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const texts: string[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) {
            texts.push(node.text);
        }

        ts.forEachChild(node, visit);
    };

    visit(file);

    return texts;
}

/** What a check finds in a file: each name, URL, handle, domain or initials it fails on. */
function findingsOf(kind: Kind, path: string, source: string): string[] {
    const category = categoryOf(path);
    const people: readonly string[] = SAMPLE_PEOPLE;

    switch (kind) {
        case 'name':
            return textsOf(path, source)
                .flatMap((text) => [...text.matchAll(FULL_NAME)].map((match) => match[0].replace(/[  ]+/g, ' ')))
                .filter((name) => !people.includes(name) && !LABELS.includes(name));
        case 'url':
            // An image fails wherever it is. In a story or test, so does a link to any host but a reserved example domain.
            return [...source.matchAll(URL)]
                .filter(([url, host], index, matches) => {
                    const before = source.slice(Math.max(0, matches[index].index - 40), matches[index].index);
                    const image = IMAGE_FILE.test(url) || IMAGE_POSITION.test(before);

                    return image || (category !== 'source' && !isReservedDomain(host));
                })
                .map(([url]) => url);
        case 'handle':
            return [...source.matchAll(HANDLE_ALT)].map((match) => match[1]);
        case 'email':
            return [...source.matchAll(EMAIL)].map((match) => match[1]).filter((domain) => !isReservedDomain(domain));
        case 'fallback':
            return [...source.matchAll(AVATAR_FALLBACK)].map((match) => match[1].trim()).filter((text) => !SAMPLE_INITIALS.includes(text));
    }
}
/** What each check is for, as its test is named. */
const TITLES: Record<Kind, string> = {
    name: 'takes every full name from src/sample-people.ts or the labels',
    url: 'loads nothing from another host',
    handle: 'gives no image a handle as its alt text',
    email: 'uses only reserved example domains in email addresses',
    fallback: 'shows the sample initials in every avatar fallback',
};

/** The stories modules on this branch when this check was written: the stories glob must find at least these. */
const STORY_MODULES = 33;

it('finds every kind of file it scans', () => {
    expect(Object.keys(stories).length, 'stories').toBeGreaterThanOrEqual(STORY_MODULES);
    expect(Object.keys(tests).length, 'tests').toBeGreaterThan(0);
    expect(Object.keys(sources).length, 'component source').toBeGreaterThan(0);
    expect(Object.keys(storybook).length, 'Storybook config').toBeGreaterThan(0);
});

describe.each(Object.entries({ ...stories, ...tests, ...sources, ...storybook }))('%s', (path, source) => {
    it.each(CHECKS[categoryOf(path)].map((kind) => [TITLES[kind], kind] as const))('%s', (_title, kind) => {
        expect(findingsOf(kind, path, source)).toEqual([]);
    });
});

// The checks themselves, on invented values that each check must flag or pass.
describe('the checks', () => {
    const story = './components/table.stories.tsx';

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
        expect(findingsOf('name', './components/table.test.tsx', "it('shows Corin Haddleby as the owner', () => {});")).toEqual([
            'Corin Haddleby',
        ]);
    });

    it('passes a sample person and a label', () => {
        expect(findingsOf('name', story, `const rows = [{ name: '${SAMPLE_PEOPLE[0]}', header: 'Created At' }];`)).toEqual([]);
    });

    it('flags an avatar URL with no file extension, held in a variable', () => {
        const source = "const avatar = 'https://avatars.imaginary-host.notatld/u/4242';\nconst image = <AvatarImage src={avatar} />;";

        expect(findingsOf('url', './components/avatar.stories.tsx', source)).toEqual(['https://avatars.imaginary-host.notatld/u/4242']);
    });

    it('passes a link to a reserved example domain, but not an image there', () => {
        const story = './components/avatar.stories.tsx';

        expect(findingsOf('url', story, '<a href="https://example.com/docs">Docs</a>')).toEqual([]);
        expect(findingsOf('url', story, '<img src="https://example.com/face.png" />')).toEqual(['https://example.com/face.png']);
    });

    it('passes a link in component source, but not a remote image', () => {
        const source = "const help = 'https://docs.imaginary-host.notatld/avatar';\nconst face = 'https://cdn.imaginary-host.notatld/face.png';";

        expect(findingsOf('url', './components/avatar.tsx', source)).toEqual(['https://cdn.imaginary-host.notatld/face.png']);
    });

    it.each([
        ['JSX', '<AvatarImage src={image} alt="@sample-handle" />'],
        ['object form', "<AvatarImage {...{ src: image, alt: '@sample-handle' }} />"],
    ])('flags a handle given as an alt in %s', (_form, source) => {
        expect(findingsOf('handle', './components/avatar.stories.tsx', source)).toEqual(['@sample-handle']);
    });

    it('flags the domain of an email address built in a template literal', () => {
        const source = 'const email = `${first}${index}@mailhost.notatld`;';

        expect(findingsOf('email', './components/grid/managed-data-grid.stories.tsx', source)).toEqual(['mailhost.notatld']);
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
        expect(findingsOf('fallback', './components/avatar.stories.tsx', '<AvatarFallback>QX</AvatarFallback>')).toEqual(['QX']);
    });
});
