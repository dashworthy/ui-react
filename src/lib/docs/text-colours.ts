import { colorValue } from '../../test-contrast';
import type { ContrastPair } from '../../test-contrast';

/*
 * For tests: the colours a docs component draws its text in, read from its
 * classes and styles, as pairs for test-contrast's `below`, which measures
 * them. This module measures nothing itself.
 */

/** A colour's name from a class's value, such as `slate-500` or `[#7c8aa0]`; null for a value that is no colour, such as `[13px]` or `center`. */
function colourName(value: string): string | null {
    return colorValue(value, 'light') === null ? null : value;
}

/** A `color` style as a colour name: jsdom gives `rgb(r, g, b)`, which becomes `[#rrggbb]`. */
function styleColour(style: string): string {
    const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(style);

    if (rgb === null) {
        throw new Error(`Not a colour this test reads: ${style}`);
    }

    return `[#${rgb
        .slice(1, 4)
        .map((channel) => Number(channel).toString(16).padStart(2, '0'))
        .join('')}]`;
}

/**
 * The text colours a class list sets, one for each variant: `text-slate-500
 * hover:text-docs-ink` gives slate-500 and, for `hover`, docs-ink. A text
 * colour with an opacity, such as `text-white/40`, throws: it is not one
 * colour on every background.
 */
export function textColours(classes: string): { variant: string; colour: string }[] {
    const found: { variant: string; colour: string }[] = [];

    for (const name of classes.split(/\s+/).filter(Boolean)) {
        const at = name.lastIndexOf(':');
        const variant = at < 0 ? '' : name.slice(0, at);
        // `!text-white` and `text-white!` are important, and as white.
        const utility = (at < 0 ? name : name.slice(at + 1)).replace(/^!|!$/g, '');

        if (!utility.startsWith('text-')) {
            continue;
        }

        const [value = '', opacity] = utility.slice('text-'.length).split('/');
        const colour = colourName(value);

        if (colour !== null && opacity !== undefined) {
            throw new Error(`A text colour with an opacity: ${name}`);
        }

        if (colour !== null) {
            found.push({ variant, colour });
        }
    }

    return found;
}

/**
 * The text colours of an element and everything in it, each on
 * `backgrounds`: from their classes (every variant but `disabled`, as WCAG
 * leaves a control that is off out) and from a `color` style. An element
 * with none draws in its parent's. `skip` leaves out an element and all it
 * holds, such as decoration hidden from screen readers.
 */
export function textPairs(
    element: Element,
    backgrounds: readonly string[],
    { skip = () => false }: { skip?: (element: Element) => boolean } = {},
): ContrastPair[] {
    if (skip(element)) {
        return [];
    }

    const label = (element.textContent ?? '').trim().slice(0, 24) || element.tagName.toLowerCase();
    const colours = textColours(element.getAttribute('class') ?? '').filter((each) => !each.variant.includes('disabled'));
    const style = element instanceof HTMLElement || element instanceof SVGElement ? element.style.color : '';

    if (style !== '') {
        colours.push({ variant: 'style', colour: styleColour(style) });
    }

    return [
        ...colours.map(({ variant, colour }): ContrastPair => [`${label}${variant ? ` (${variant})` : ''}`, colour, backgrounds]),
        ...[...element.children].flatMap((child) => textPairs(child, backgrounds, { skip })),
    ];
}

/** Whether an element is hidden from screen readers by its own aria-hidden: decoration. */
export const decoration = (element: Element) => element.getAttribute('aria-hidden') === 'true';

/**
 * The classes of an element and everything in it that draw in an app theme
 * colour, one that changes under `.dark`, such as `text-muted-foreground`,
 * `ring-ring/50` or `data-[state=active]:bg-background`, or that change under
 * `dark:` themselves. A docs part draws in the docs colours, which stay light.
 */
export function themeTokenClasses(element: Element): string[] {
    const found = new Set<string>();

    for (const each of [element, ...element.querySelectorAll('*')]) {
        for (const name of (each.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)) {
            const utility = (name.split(':').at(-1) ?? '').replace(/^!|!$/g, '').split('/')[0] ?? '';
            // The longest colour a utility ends in: `bg-background` in `background`, `outline-docs-accent` in `docs-accent`, not `accent`.
            const colour = [...utility.matchAll(/-/g)]
                .map(({ index }) => utility.slice(index + 1))
                .find((each) => colorValue(each, 'light') !== null);
            const themed = colour !== undefined && colorValue(colour, 'light') !== colorValue(colour, 'dark');

            if (name.split(':').includes('dark') || themed) {
                found.add(name);
            }
        }
    }

    return [...found].sort();
}
