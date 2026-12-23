/// <reference types="vite/client" />

import { describe, expect, it } from 'vitest';

import { SAMPLE_PEOPLE } from './sample-people';

// Each file's source, as written.
const stories = import.meta.glob<string>('./**/*.stories.tsx', { query: '?raw', import: 'default', eager: true });
const tests = import.meta.glob<string>('./**/*.test.{ts,tsx}', { query: '?raw', import: 'default', eager: true });

/** The files that show sample people by name. */
const peopleFiles = import.meta.glob<string>(
    [
        './components/grid/managed-data-grid.stories.tsx',
        './components/table.stories.tsx',
        './components/grid/managed-data-grid.refetch.test.tsx',
        './lib/grid/use-retained-selection.test.tsx',
    ],
    { query: '?raw', import: 'default', eager: true },
);

/** Quoted text shaped like a full name: two or more capitalised words. */
const FULL_NAME = /(['"`])([A-Z][a-z]+(?:[ -][A-Z][a-z]+)+)\1/g;

/** Text in those files shaped like a full name that is not one. */
const LABELS = ['Created At'];

/** An http(s) URL given as an image: in a src, or ending in an image file's extension. */
const IMAGE_URL = /\bsrc(?:Set)?\s*[=:]\s*\{?\s*['"`]https?:\/\/|https?:\/\/[^\s'"`)]+\.(?:png|jpe?g|gif|svg|webp|avif)\b/gi;

const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g;

/** Domains reserved for examples and tests (RFC 2606), which no mailbox can be at. */
const isReservedDomain = (domain: string) => /^(?:example\.(?:com|org|net)|.+\.test)$/i.test(domain);

describe.each(Object.entries(stories))('%s', (_path, source) => {
    it('loads no image from the network', () => {
        expect(source.match(IMAGE_URL) ?? []).toEqual([]);
    });

    it('gives no image a handle as its alt text', () => {
        expect(source.match(/\balt=\{?\s*['"`]@[^'"`]*['"`]/g) ?? []).toEqual([]);
    });
});

describe.each(Object.entries(peopleFiles))('%s', (_path, source) => {
    it('takes every sample person name from src/sample-people.ts', () => {
        const names = [...source.matchAll(FULL_NAME)].map((match) => match[2]);
        const people: readonly string[] = SAMPLE_PEOPLE;

        expect(names.filter((name) => !LABELS.includes(name) && !people.includes(name))).toEqual([]);
    });
});

it('checks the four files that show sample people', () => {
    expect(Object.keys(peopleFiles)).toHaveLength(4);
});

describe.each(Object.entries({ ...stories, ...tests }))('%s', (_path, source) => {
    it('uses only reserved example domains in email addresses', () => {
        const domains = [...source.matchAll(EMAIL)].map((match) => match[1]);

        expect(domains.filter((domain) => !isReservedDomain(domain))).toEqual([]);
    });
});
