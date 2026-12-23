import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/*
 * For tests: the colours a docs component draws with, read from the Tailwind
 * classes of what it renders and from the theme, and their contrast against
 * the backgrounds a docs page puts it on. WCAG asks 4.5:1 for text (1.4.3),
 * and 3:1 for a focus outline, an icon or a state marker (1.4.11). The colour
 * maths is docs-contrast.test.tsx's.
 */

const read = (path: string) => readFileSync(resolve(__dirname, path), 'utf8');
const themeCss = read('../../theme.css');
const tailwindCss = read('../../../node_modules/tailwindcss/theme.css');

/** The custom properties set in a block of CSS, by name. */
function properties(css: string): Record<string, string> {
    return Object.fromEntries([...css.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));
}

/** The custom properties theme.css sets on `:root`, in every block whose selectors include it, such as `:root, :host`, as docs-contrast.test.tsx reads them. */
const root: Record<string, string> = Object.assign(
    {},
    ...[...themeCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}@;]+)\{([^{}]*)\}/g)]
        .filter((block) => block[1].split(',').map((selector) => selector.trim()).includes(':root'))
        .map((block) => properties(block[2])),
);
const tailwind = properties(tailwindCss);

/** The three backgrounds a docs component is drawn on. */
export const BACKGROUNDS: Record<string, string> = {
    'docs-page': 'var(--docs-page)',
    'docs-surface': 'var(--docs-surface)',
    white: '#ffffff',
};

/** A colour as sRGB channels from 0 to 1: hex, `oklch(L% C h)`, or `var(--docs-…)` from the theme. */
function srgb(value: string): number[] {
    const variable = /^var\(--([\w-]+)\)$/.exec(value);

    if (variable) {
        return srgb(root[variable[1]] ?? '');
    }

    const hex = /^#([0-9a-f]{6})$/i.exec(value);

    if (hex) {
        return [0, 2, 4].map((at) => parseInt(hex[1].slice(at, at + 2), 16) / 255);
    }

    const oklch = /^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)$/.exec(value);

    if (!oklch) {
        throw new Error(`Not a colour this check reads: ${value}`);
    }

    const [lightness, chroma, hue] = [Number(oklch[1]) / 100, Number(oklch[2]), Number(oklch[3])];
    const a = chroma * Math.cos((hue * Math.PI) / 180);
    const b = chroma * Math.sin((hue * Math.PI) / 180);
    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const linear = [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];

    return linear.map((channel) => {
        const clamped = Math.min(1, Math.max(0, channel));

        return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
    });
}

/** A colour, at an opacity from 0 to 1. */
export type Paint = { colour: string; alpha: number };

/** The channels of a paint laid over an opaque background. */
function over(paint: Paint, background: string): number[] {
    const [top, bottom] = [srgb(paint.colour), srgb(background)];

    return top.map((channel, index) => paint.alpha * channel + (1 - paint.alpha) * bottom[index]);
}

function luminance(channels: number[]): number {
    const [r, g, b] = channels.map((channel) =>
        channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
    );

    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG's contrast ratio of a paint, laid over a background, against that background. */
export function contrast(paint: Paint | string, background: string): number {
    const top = typeof paint === 'string' ? { colour: paint, alpha: 1 } : paint;
    const [high, low] = [luminance(over(top, background)), luminance(srgb(background))].sort((x, y) => y - x);

    return (high + 0.05) / (low + 0.05);
}

/** A class split into its variants, such as `hover` or `data-[state=open]`, and its utility. */
function split(name: string): { variants: string[]; utility: string } {
    const parts: string[] = [];
    let depth = 0;
    let part = '';

    for (const char of name) {
        if (char === '[') {
            depth += 1;
        } else if (char === ']') {
            depth -= 1;
        }

        if (char === ':' && depth === 0) {
            parts.push(part);
            part = '';
        } else {
            part += char;
        }
    }

    return { variants: parts, utility: part.replace(/^!|!$/g, '') };
}

/** The paint a colour utility's value names, such as `docs-ink`, `slate-500/40` or `[#16a34a]/30`, or null. */
function paintOf(value: string): Paint | null {
    const [name, opacity] = value.split('/');
    const alpha = opacity === undefined ? 1 : Number(opacity) / 100;
    const arbitrary = /^\[(#[0-9a-f]{6})\]$/i.exec(name);

    if (arbitrary) {
        return { colour: arbitrary[1], alpha };
    }

    if (name === 'white' || name === 'black') {
        return { colour: name === 'white' ? '#ffffff' : '#000000', alpha };
    }

    if (name.startsWith('docs-') && root[name] !== undefined) {
        return { colour: `var(--${name})`, alpha };
    }

    const named = tailwind[`color-${name}`];

    return named ? { colour: named, alpha } : null;
}

export type Kind = 'text' | 'bg' | 'outline' | 'border';

/** A colour class of an element: its paint, and the variants it is drawn under, none for always. */
export type ColourClass = Paint & { variants: string[]; name: string };

/**
 * The colour classes of a kind in a class list. A variant with a selector of
 * its own, such as `[&_code]:`, styles what the element holds, so it is left out.
 */
export function colourClasses(className: string, kind: Kind): ColourClass[] {
    const found: ColourClass[] = [];

    for (const name of className.split(/\s+/).filter(Boolean)) {
        const { variants, utility } = split(name);

        if (variants.some((variant) => variant.startsWith('[')) || !utility.startsWith(`${kind}-`)) {
            continue;
        }

        const paint = paintOf(utility.slice(kind.length + 1));

        if (paint) {
            found.push({ ...paint, variants, name });
        }
    }

    return found;
}

/** The opacity a class list sets, such as 0.4 for `opacity-40`, or 1. */
function opacityOf(className: string): number {
    for (const name of className.split(/\s+/)) {
        const { variants, utility } = split(name);
        const match = /^opacity-(\d+)$/.exec(utility);

        if (match && variants.length === 0) {
            return Number(match[1]) / 100;
        }
    }

    return 1;
}

const classOf = (element: Element) => element.getAttribute('class') ?? '';

/** The element and its ancestors, nearest first. */
function chain(element: Element): Element[] {
    const found: Element[] = [];

    for (let at: Element | null = element; at; at = at.parentElement) {
        found.push(at);
    }

    return found;
}

/**
 * The text colours an element is drawn in: those of the nearest element up
 * its chain with one always on, and any its state variants set on the way.
 */
function textColours(element: Element): ColourClass[] {
    const found: ColourClass[] = [];

    for (const at of chain(element)) {
        const own = colourClasses(classOf(at), 'text');

        found.push(...own);

        if (own.some((paint) => paint.variants.length === 0)) {
            return found;
        }
    }

    return found;
}

/**
 * The backgrounds an element is drawn on: the nearest opaque one up its
 * chain, laid under any it sets for a state on the way, or the docs page's
 * three when nothing up the chain paints one.
 */
function backgrounds(element: Element): { name: string; colour: string }[] {
    const states: ColourClass[] = [];

    for (const at of chain(element)) {
        const own = colourClasses(classOf(at), 'bg');
        const always = own.find((paint) => paint.variants.length === 0 && paint.alpha === 1);

        states.push(...own.filter((paint) => paint !== always));

        if (always) {
            return [always, ...states].map((paint) => ({ name: paint.name, colour: paint.colour }));
        }
    }

    // A state's background, such as a selected row's, over each of the page's three.
    return [
        ...Object.entries(BACKGROUNDS).map(([name, colour]) => ({ name, colour })),
        ...states.flatMap((paint) =>
            Object.entries(BACKGROUNDS).map(([name, colour]) => ({
                name: `${paint.name} on ${name}`,
                colour: paint.alpha === 1 ? paint.colour : rgbHex(over(paint, colour)),
            })),
        ),
    ];
}

/** Channels from 0 to 1 as a hex colour. */
function rgbHex(channels: number[]): string {
    return `#${channels.map((channel) => Math.round(channel * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** The opacity an element is drawn at: the product of its own and its ancestors'. */
function opacity(element: Element): number {
    return chain(element).reduce((product, at) => product * opacityOf(classOf(at)), 1);
}

/** Whether an element is hidden from the eye: sr-only, or in a hidden element. */
function unseen(element: Element): boolean {
    return chain(element).some((at) => at.classList.contains('sr-only') || at.hasAttribute('hidden'));
}

/** What a failure is about: an element's text, or its tag. */
function nameOf(element: Element): string {
    const text = element.textContent?.trim().replace(/\s+/g, ' ') ?? '';

    return text ? `"${text.slice(0, 40)}"` : `<${element.tagName.toLowerCase()}>`;
}

/** Each colour of a paint list against each background below a minimum, as `what colour on background: ratio`. */
function pairsBelow(what: string, paints: ColourClass[], under: { name: string; colour: string }[], alpha: number, minimum: number): string[] {
    return paints.flatMap((paint) =>
        under
            .map((background) => ({ background, ratio: contrast({ colour: paint.colour, alpha: paint.alpha * alpha }, background.colour) }))
            .filter(({ ratio }) => ratio < minimum)
            .map(({ background, ratio }) => `${what} ${paint.name} on ${background.name}: ${ratio.toFixed(2)}`),
    );
}

/**
 * Every text the reader sees under `root` whose colour falls below 4.5:1 on
 * what it is drawn on, in any state its classes give it. Text with no colour
 * of its own up to the document takes the body's, which .dark changes, so it
 * fails too.
 */
export function textBelow(root: Element, minimum = 4.5): string[] {
    const failures: string[] = [];
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);

    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const element = node.parentElement;

        if (!element || !node.textContent?.trim() || unseen(element)) {
            continue;
        }

        const colours = textColours(element);

        if (colours.length === 0) {
            failures.push(`${nameOf(element)} has no text colour of its own`);
            continue;
        }

        failures.push(...pairsBelow(nameOf(element), colours, backgrounds(element), opacity(element), minimum));
    }

    return [...new Set(failures)];
}

/** Every icon (svg) under `root` drawn below 3:1 on what it is drawn on, in any state its classes give it. */
export function iconsBelow(root: Element, minimum = 3): string[] {
    return [
        ...new Set(
            [...root.querySelectorAll('svg')]
                .filter((svg) => !unseen(svg))
                .flatMap((svg) => {
                    const colours = textColours(svg);
                    const what = `icon ${svg.getAttribute('class') ?? ''}`.trim();

                    return colours.length === 0
                        ? [`${what} has no colour of its own`]
                        : pairsBelow(what, colours, backgrounds(svg), opacity(svg), minimum);
                }),
        ),
    ];
}

/** The variants under which a control shows that it has focus or is the one picked. */
const FOCUS = ['focus-visible', 'focus', 'data-[selected=true]', 'data-[highlighted]'];

const CONTROLS = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]), [role="option"]';

/**
 * Every control under `root` whose focus outline is not the docs' one: a
 * solid `outline-docs-accent`, 2px or wider, at 3:1 on each of the page's
 * three backgrounds, drawn so a shadow root draws it too. Its style and width
 * are set alone, as `outline-solid` and `[outline-width:2px]`, as in #4's
 * FOCUS tokens: `outline-2` and the `ring` utilities read `--tw-*` variables
 * that only Tailwind's @property rules set, and a shadow root has none.
 */
export function outlinesBelow(root: Element): string[] {
    return [...root.querySelectorAll(CONTROLS)].flatMap((control) => {
        const className = classOf(control);
        const outlines = colourClasses(className, 'outline').filter((paint) => paint.variants.some((variant) => FOCUS.includes(variant)));
        const what = nameOf(control);
        const utilities = className.split(/\s+/).filter(Boolean).map(split);
        const onFocus = utilities.filter(({ variants }) => variants.some((variant) => FOCUS.includes(variant))).map(({ utility }) => utility);
        const widths = onFocus.filter((utility) => /^\[outline-width:([2-9]|\d{2,})px\]$/.test(utility));
        const unsafe = utilities.map(({ utility }) => utility).filter((utility) => /^outline-(\d+|\[\d+px\])$/.test(utility) || /^ring(-|$)/.test(utility));

        if (outlines.length === 0 || widths.length === 0 || !onFocus.includes('outline-solid')) {
            return [`${what} draws no solid 2px focus outline that a shadow root draws`, ...unsafe.map((utility) => `${what} uses ${utility}, which a shadow root does not draw`)];
        }

        return [
            ...unsafe.map((utility) => `${what} uses ${utility}, which a shadow root does not draw`),
            ...outlines.filter((paint) => paint.colour !== 'var(--docs-accent)' || paint.alpha !== 1).map((paint) => `${what} outline ${paint.name} is not outline-docs-accent`),
            ...pairsBelow(`${what} outline`, outlines, Object.entries(BACKGROUNDS).map(([name, colour]) => ({ name, colour })), 1, 3),
        ];
    });
}

/** The shadcn theme's colour names, which .dark turns dark. */
const THEME_COLOUR =
    /^(?:bg|text|border(?:-[xytrbl])?|ring|ring-offset|outline|fill|stroke|divide|caret|accent|decoration|shadow|from|via|to)-(?:background|foreground|card|popover|primary|secondary|muted|accent|destructive|border|input|ring|sidebar|chart|success|info|warning)(?:-[\w-]+)?(?:\/\d+)?$/;

/** A border width utility, such as `border` or `border-b-2`, which takes the theme's --border unless a colour is set. */
const BORDER_WIDTH = /^border(?:-[xytrbl])?(?:-\d+)?$/;

/**
 * Every class under `root`, and on it, that draws in the shadcn theme's
 * colours rather than the docs': a theme colour such as `bg-popover`, a
 * `dark:` class, or a border with no colour of its own, which takes the
 * theme's --border. The docs components are drawn light, so each is a place
 * where .dark would darken them.
 */
export function themeColourClasses(root: Element): string[] {
    const found = new Set<string>();

    for (const element of [root, ...root.querySelectorAll('*')]) {
        const names = classOf(element).split(/\s+/).filter(Boolean);
        const parts = names.map(split);

        for (const [index, { variants, utility }] of parts.entries()) {
            if (variants.includes('dark') || THEME_COLOUR.test(utility)) {
                found.add(names[index]);
            }
        }

        const width = parts.some(({ variants, utility }) => variants.length === 0 && BORDER_WIDTH.test(utility));
        const colour = parts.some(
            ({ utility }) =>
                /^border(?:-[xytrbl])?-(?:transparent|current|inherit)$/.test(utility) ||
                colourClasses(`${utility.replace(/^border-[xytrbl]-/, 'border-')}`, 'border').length > 0,
        );

        if (width && !colour) {
            found.add(`${names.filter((name) => BORDER_WIDTH.test(split(name).utility)).join(' ')} (no border colour)`);
        }
    }

    return [...found];
}
