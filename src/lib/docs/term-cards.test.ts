import { describe, expect, it } from 'vitest';

import { placeCard, samePage, termOf } from './term-cards';

describe('termOf', () => {
    it('finds the term of an event inside it', () => {
        const article = document.createElement('article');

        article.innerHTML = '<p>A <a href="#words" class="docs-term" data-term="gate"><strong>gate</strong></a> stops a run.</p>';

        const link = article.querySelector('a')!;

        expect(termOf(link.querySelector('strong'))).toBe(link);
        expect(termOf(article)).toBeNull();
        expect(termOf(null)).toBeNull();
    });
});

describe('placeCard', () => {
    const view = { width: 1000, height: 800 };
    // The page's corner, with the page scrolled down by 100px.
    const page = { top: -100, left: 0 };

    it('puts the card under the term, in page coordinates', () => {
        expect(placeCard({ top: 100, bottom: 120, left: 200 }, { width: 320, height: 150 }, view, page)).toEqual({
            top: 228,
            left: 200,
            above: false,
        });
    });

    it('puts it over the term when there is no room below, and inside the window', () => {
        expect(placeCard({ top: 700, bottom: 720, left: 900 }, { width: 320, height: 150 }, view, page)).toEqual({
            top: 642,
            left: 668,
            above: true,
        });
    });

    it('counts from a positioned element that holds the card', () => {
        expect(
            placeCard({ top: 100, bottom: 120, left: 200 }, { width: 320, height: 150 }, view, { top: 40, left: 60 }),
        ).toEqual({ top: 88, left: 140, above: false });
    });
});

describe('samePage', () => {
    it('is this page whatever its fragment, and not another', () => {
        expect(samePage(`${window.location.pathname}#gates`)).toBe(true);
        expect(samePage('/docs/0.x/gates')).toBe(false);
        expect(samePage('https://example.com/')).toBe(false);
    });
});
