import { describe, expect, it } from 'vitest';

import { decoration, textColours, textPairs, themeTokenClasses } from './text-colours';

/** An element holding `html`, to read colours from. */
function holding(html: string): HTMLElement {
    const element = document.createElement('div');

    element.innerHTML = html;

    return element;
}

describe('themeTokenClasses', () => {
    it('finds the classes that draw in an app theme colour, or change under dark:', () => {
        const element = holding(
            '<p class="text-muted-foreground ring-ring/50">a</p><span class="data-[state=active]:bg-background dark:text-white">b</span>',
        );

        expect(themeTokenClasses(element)).toEqual(
            ['data-[state=active]:bg-background', 'dark:text-white', 'ring-ring/50', 'text-muted-foreground'].sort(),
        );
    });

    it('leaves the docs colours, the palette and a hex colour, though accent is also an app theme colour', () => {
        const element = holding('<p class="outline-docs-accent text-slate-400 bg-[#0b1324]">a</p>');

        expect(themeTokenClasses(element)).toEqual([]);
    });
});

describe('textColours', () => {
    it('reads each text colour with its variant, and skips text sizes and alignment', () => {
        expect(textColours('text-[13px] text-center text-slate-500 hover:text-docs-ink text-[#7c8aa0]')).toEqual([
            { variant: '', colour: 'slate-500' },
            { variant: 'hover', colour: 'docs-ink' },
            { variant: '', colour: '[#7c8aa0]' },
        ]);
    });

    it('throws on a text colour with an opacity, which is not one colour on every background', () => {
        expect(() => textColours('text-white/40')).toThrow('A text colour with an opacity: text-white/40');
    });
});

describe('textPairs', () => {
    it('reads a color style as a hex colour, and each class colour, on each background', () => {
        const element = holding('<p class="text-slate-600">a</p><span style="color: rgb(1, 2, 3)">b</span>');

        expect(textPairs(element, ['white', 'docs-surface'])).toEqual([
            ['a', 'slate-600', ['white', 'docs-surface']],
            ['b (style)', '[#010203]', ['white', 'docs-surface']],
        ]);
    });

    it('leaves out disabled: colours, as WCAG leaves out a control that is off, and what skip names', () => {
        const element = holding(
            '<button class="text-docs-ink disabled:text-slate-300">go</button><span aria-hidden="true" class="text-slate-300">$</span>',
        );

        expect(textPairs(element, ['white'], { skip: decoration })).toEqual([['go', 'docs-ink', ['white']]]);
    });
});

describe('decoration', () => {
    it('is an element hidden from screen readers by its own aria-hidden', () => {
        const [hidden, shown] = [...holding('<span aria-hidden="true"></span><span aria-hidden="false"></span>').children];

        expect(decoration(hidden!)).toBe(true);
        expect(decoration(shown!)).toBe(false);
    });
});
