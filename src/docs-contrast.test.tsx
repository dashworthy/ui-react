import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { composeStories } from '@storybook/react-vite';
import { compile, optimize } from '@tailwindcss/node';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FigureFrame } from './components/docs/figure-frame';
import {
    choiceClass,
    lineStyle,
    TERMINAL_PALETTE,
    TERMINAL_TOKEN_CLASSES,
    TerminalWindow,
} from './components/docs/terminal';
import * as terminalStories from './components/docs/terminal.stories';
import { COLOURS, FOCUS } from './lib/docs/tokens';

/*
 * The docs' text colours against what they are drawn on: 4.5:1 for text
 * (WCAG 1.4.3) and 3:1 for a control drawn as a glyph (WCAG 1.4.11).
 */

const read = (path: string) => readFileSync(resolve(__dirname, path), 'utf8');
const themeCss = read('theme.css');
const docsCss = read('docs.css');
const tailwindCss = read('../node_modules/tailwindcss/theme.css');

/** The custom properties set in a block of CSS, by name. */
function properties(css: string): Record<string, string> {
    return Object.fromEntries([...css.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));
}

/** The custom properties theme.css sets on `:root`, in every block whose selectors include it, such as `:root, :host`. */
const root: Record<string, string> = Object.assign(
    {},
    ...[...themeCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}@;]+)\{([^{}]*)\}/g)]
        .filter((block) => block[1].split(',').map((selector) => selector.trim()).includes(':root'))
        .map((block) => properties(block[2])),
);
const tailwind = properties(tailwindCss);
const prose = properties(docsCss);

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
        throw new Error(`Not a colour this test reads: ${value}`);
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

/** WCAG's contrast ratio between two colours. */
function contrast(first: string, second: string): number {
    const luminance = (value: string) => {
        const [r, g, b] = srgb(value).map((channel) =>
            channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
        );

        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [high, low] = [luminance(first), luminance(second)].sort((x, y) => y - x);

    return (high + 0.05) / (low + 0.05);
}

/** The text colour a class list sets, such as `text-slate-500`, `text-[#7c8aa0]` or `text-docs-ink`. */
function textColour(classes: string): string {
    for (const name of classes.split(/\s+/)) {
        const arbitrary = /^text-\[(#[0-9a-f]{6})\]$/i.exec(name);

        if (arbitrary) {
            return arbitrary[1];
        }

        if (name === 'text-white') {
            return '#ffffff';
        }

        const docs = /^text-docs-([\w-]+)$/.exec(name);

        if (docs) {
            return `var(--docs-${docs[1]})`;
        }

        const named = /^text-([a-z]+-\d{2,3})$/.exec(name);

        if (named && tailwind[`color-${named[1]}`]) {
            return tailwind[`color-${named[1]}`];
        }
    }

    throw new Error(`No text colour in: ${classes}`);
}

/** A colour drawn at `alpha` over a background, as hex: what the eye sees of a translucent mark. */
function over(colour: string, alpha: number, background: string): string {
    const top = srgb(colour);
    const bottom = srgb(background);

    return `#${top
        .map((channel, n) => Math.round((alpha * channel + (1 - alpha) * bottom[n]) * 255).toString(16).padStart(2, '0'))
        .join('')}`;
}

/** The CSS that Tailwind, the theme and docs.css build for these classes. */
async function build(candidates: string[]): Promise<string> {
    const compiler = await compile("@import 'tailwindcss';\n@import './theme.css';\n@import './docs.css';\n", {
        base: __dirname,
        onDependency: () => {},
    });

    return compiler.build(candidates);
}

/** The colour of the bottom border a class list sets, such as `border-sky-400` or `border-b-[#38bdf8]`. */
function borderColour(classes: string): string {
    for (const name of classes.split(/\s+/)) {
        const arbitrary = /^border-(?:b-)?\[(#[0-9a-f]{6})\]$/i.exec(name);

        if (arbitrary) {
            return arbitrary[1];
        }

        const named = /^border-(?:b-)?([a-z]+-\d{2,3})$/.exec(name);

        if (named && tailwind[`color-${named[1]}`]) {
            return tailwind[`color-${named[1]}`];
        }
    }

    throw new Error(`No border colour in: ${classes}`);
}

/**
 * The colour a `focus-visible:` utility of a kind sets, such as
 * `focus-visible:outline-docs-accent` or `focus-visible:ring-white`, or null.
 * A ring may also be a box-shadow of its own, such as
 * `focus-visible:[box-shadow:0_0_0_2px_#fff]`.
 */
function focusColour(classes: string, kind: 'outline' | 'ring'): string | null {
    for (const name of classes.split(/\s+/)) {
        const shadow = kind === 'ring' ? /^focus-visible:\[box-shadow:0_0_0_\d+px_#([0-9a-f]{3}|[0-9a-f]{6})\]$/i.exec(name)?.[1] : undefined;

        if (shadow !== undefined) {
            return `#${shadow.length === 3 ? [...shadow].map((digit) => digit + digit).join('') : shadow}`;
        }

        const value = new RegExp(`^focus-visible:${kind}-(.+)$`).exec(name)?.[1];

        if (value === undefined) {
            continue;
        }

        if (value === 'white') {
            return '#ffffff';
        }

        const arbitrary = /^\[(#[0-9a-f]{6})\]$/i.exec(value);

        if (arbitrary) {
            return arbitrary[1];
        }

        if (/^docs-[\w-]+$/.test(value)) {
            return `var(--${value})`;
        }

        if (tailwind[`color-${value}`]) {
            return tailwind[`color-${value}`];
        }
    }

    return null;
}

/** Every surface a docs control may sit on: the light ones, and the dark terminal and its bar. */
const SURFACES: [string, string][] = [
    ['docs-page', 'var(--docs-page)'],
    ['white', '#ffffff'],
    ['docs-surface', 'var(--docs-surface)'],
    ['docs-terminal', 'var(--docs-terminal)'],
    ['docs-terminal-bar', 'var(--docs-terminal-bar)'],
];

/**
 * The surfaces a control's focus does not stand out on (WCAG 1.4.11): it
 * does if its outline is at 3:1 on the surface, or if a ring at its edge is,
 * with the outline at 3:1 on that ring, so the two read as one mark.
 */
function focusMisses(classes: string): string[] {
    const outline = focusColour(classes, 'outline');
    const ring = focusColour(classes, 'ring');

    if (outline === null) {
        return ['no focus outline'];
    }

    return SURFACES.filter(
        ([, surface]) =>
            contrast(outline, surface) < 3 && (ring === null || contrast(ring, surface) < 3 || contrast(outline, ring) < 3),
    ).map(
        ([on, surface]) =>
            `${on}: outline ${contrast(outline, surface).toFixed(2)}, ${ring === null ? 'no ring' : `ring ${contrast(ring, surface).toFixed(2)}`}`,
    );
}

/** The outline-style declarations of the `:focus-visible` rules Tailwind builds for a class list. */
async function focusOutlineStyles(classes: string): Promise<string[]> {
    const css = optimize(await build(classes.split(/\s+/))).code;

    return [...css.matchAll(/[^{}]*:focus-visible[^{}]*\{([^}]*)\}/g)].flatMap((rule) =>
        [...rule[1].matchAll(/(?:--tw-)?outline-style:\s*[^;]+/g)].map((declaration) => declaration[0].trim()),
    );
}

/**
 * The declarations of the `:focus-visible` rules Tailwind builds for a class
 * list that read a `--tw-*` variable with no fallback. Only Tailwind's
 * @property rules give those variables a value, and a stylesheet in a shadow
 * root does not register them, so there such a declaration draws nothing.
 */
async function focusTailwindReads(classes: string): Promise<string[]> {
    const css = optimize(await build(classes.split(/\s+/))).code;

    return [...css.matchAll(/[^{}]*:focus-visible[^{}]*\{([^}]*)\}/g)].flatMap((rule) =>
        rule[1]
            .split(';')
            .map((declaration) => declaration.trim())
            .filter((declaration) => /var\(\s*--tw-[\w-]+\s*\)/.test(declaration)),
    );
}

/** Each pair below `minimum`, as `name on background: ratio`. */
function below(minimum: number, pairs: [string, string, string, string][]): string[] {
    return pairs
        .filter(([, colour, , background]) => contrast(colour, background) < minimum)
        .map(([name, colour, on, background]) => `${name} on ${on}: ${contrast(colour, background).toFixed(2)}`);
}

describe('the docs article colours', () => {
    const backgrounds: [string, string][] = [
        ['docs-page', 'var(--docs-page)'],
        ['white', '#ffffff'],
        ['docs-surface', 'var(--docs-surface)'],
    ];

    it('keeps body text, headings and links at 4.5:1 on the page, white and the surface', () => {
        const text: [string, string][] = [
            ['docs-body', 'var(--docs-body)'],
            ['docs-ink', 'var(--docs-ink)'],
            ['docs-accent (links)', 'var(--docs-accent)'],
        ];

        expect(below(4.5, text.flatMap(([name, colour]) => backgrounds.map(([on, background]) => [name, colour, on, background] as [string, string, string, string])))).toEqual([]);
    });

    it("draws a link's underline at 3:1 on the page, white and the surface", () => {
        const link = /:where\(a\)[^{]*\{\s*@apply ([^;]+);/.exec(docsCss)?.[1] ?? '';
        const decoration = /(?:^|\s)decoration-docs-accent(?:\/(\d+))?(?:\s|$)/.exec(link);

        expect(decoration, link).not.toBeNull();

        const alpha = decoration?.[1] === undefined ? 1 : Number(decoration[1]) / 100;
        const underline = backgrounds.map(
            ([on, background]) => ['underline', over('var(--docs-accent)', alpha, background), on, background] as [string, string, string, string],
        );

        expect(below(3, underline)).toEqual([]);
    });

    it('draws list bullets at 3:1 on the page, white and the surface', () => {
        expect(below(3, backgrounds.map(([on, background]) => ['tw-prose-bullets', prose['tw-prose-bullets'], on, background] as [string, string, string, string]))).toEqual([]);
    });

    it("prints a writer's plain pre in its own colours, not light text on the white page", async () => {
        const css = optimize(await build(['prose', 'docs-prose'])).code;
        const pre = /\.docs-prose :where\(pre\):not\(:where\(\.not-prose, ?\.not-prose \*\)\)\s*\{([^}]*)\}/g;
        const bodies = [...css.matchAll(pre)].map((match) => match[1]).join('\n');

        expect(bodies).toMatch(/(?:^|[\s;])print-color-adjust:\s*exact/);
        expect(bodies).toMatch(/-webkit-print-color-adjust:\s*exact/);
    });

    it("draws a writer's plain pre as a terminal draws code", () => {
        expect(prose['tw-prose-pre-bg']).toBe('var(--docs-terminal)');
        expect(prose['tw-prose-pre-code']).toBe(TERMINAL_PALETTE.plain);
        expect(below(4.5, [['tw-prose-pre-code', prose['tw-prose-pre-code'], 'docs-terminal', 'var(--docs-terminal)']])).toEqual([]);
    });

    it('keeps captions and list counters at 4.5:1 on the page and white', () => {
        const text = ['tw-prose-captions', 'tw-prose-counters'].map((name) => [name, prose[name]] as [string, string]);

        expect(text.filter(([, colour]) => colour === undefined)).toEqual([]);
        expect(below(4.5, text.flatMap(([name, colour]) => backgrounds.slice(0, 2).map(([on, background]) => [name, colour, on, background] as [string, string, string, string])))).toEqual([]);
    });
});

/** A COLOURS token's role, from its doc comment: `Mark:`, `Decoration:` or `Wash:` at its start, or else text. */
type ColourRole = { name: string; value: string; role: 'text' | 'mark' | 'decoration' | 'wash'; under: string | null };

/** Each COLOURS token in lib/docs/tokens.ts, with the role its doc comment gives it. */
function colourRoles(): ColourRole[] {
    const tokens = read('lib/docs/tokens.ts');
    const start = tokens.indexOf('export const COLOURS = {');
    const block = tokens.slice(start, tokens.indexOf('} as const;', start));

    return [...block.matchAll(/(?:\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*)?(\w+): '(#[0-9a-f]{6})',/gi)].map((match) => {
        const comment = (match[1] ?? '').replace(/^\s*\*\s?/gm, ' ').trim();
        const role = /^Mark:/.test(comment) ? 'mark' : /^Decoration:/.test(comment) ? 'decoration' : /^Wash:/.test(comment) ? 'wash' : 'text';

        return { name: match[2], value: match[3], role, under: role === 'wash' ? (/`(\w+)`/.exec(comment)?.[1] ?? null) : null };
    });
}

describe('the docs colour tokens', () => {
    const tokens = colourRoles();
    const surfaces: [string, string][] = [
        ['docs-page', 'var(--docs-page)'],
        ['white', '#ffffff'],
        ['docs-surface', 'var(--docs-surface)'],
    ];

    it('gives every COLOURS token a role, from its doc comment', () => {
        expect(tokens.map(({ name, value }) => [name, value])).toEqual(Object.entries(COLOURS));
        expect(tokens.filter(({ role, under }) => role === 'wash' && (under === null || !(under in COLOURS))).map(({ name }) => name)).toEqual([]);
    });

    it('keeps each text colour at 4.5:1 and each mark at 3:1 on the page, white and the surface, and the text a wash names at 4.5:1 on it', () => {
        const pairs = (minimum: number, role: ColourRole['role']) =>
            below(
                minimum,
                tokens
                    .filter((token) => token.role === role)
                    .flatMap(({ name, value }) => surfaces.map(([on, surface]) => [`${name} (${role})`, value, on, surface] as [string, string, string, string])),
            );
        const washes = below(
            4.5,
            tokens
                .filter(({ role }) => role === 'wash')
                .map(({ name, value, under }) => [`${under} (text)`, COLOURS[under as keyof typeof COLOURS], name, value] as [string, string, string, string]),
        );

        expect([...pairs(4.5, 'text'), ...pairs(3, 'mark'), ...washes]).toEqual([]);
    });
});

describe('the figure frame colours', () => {
    it('keeps the caption at 4.5:1 and the replay control at 3:1 on the surface', () => {
        render(
            <FigureFrame caption="a flow" label="A flow" onReplay={() => {}}>
                <p>The figure</p>
            </FigureFrame>,
        );

        const caption = screen.getByText('[ fig. a flow ]');
        const replay = screen.getByRole('button', { name: 'Play the figure again' });
        const surface = 'var(--docs-surface)';

        expect(below(4.5, [['caption', textColour(caption.className), 'docs-surface', surface]])).toEqual([]);
        expect(below(3, [['replay', textColour(replay.className), 'docs-surface', surface]])).toEqual([]);
    });

    it("draws the replay control's focus solid, at 3:1 on every surface a figure sits on, the dark terminal included, in the docs focus style", async () => {
        render(
            <FigureFrame caption={null} label="A flow" onReplay={() => {}}>
                <p>The figure</p>
            </FigureFrame>,
        );

        const replay = screen.getByRole('button', { name: 'Play the figure again' });
        const styles = await focusOutlineStyles(replay.className);

        // Without a caption the control sits over the figure's top right, which may be a terminal's bar.
        expect(focusMisses(replay.className)).toEqual([]);
        // Solid in the CSS itself, not only through the @property default of --tw-outline-style, which a shadow root ignores.
        expect(styles.some((style) => /solid$/.test(style)), styles.join('; ')).toBe(true);
        expect(replay).toHaveClass(...FOCUS.ring.split(' '));
    });
});

describe('the docs focus style', () => {
    it('stands out at 3:1 on every surface, light or dark, and is solid', async () => {
        const styles = await focusOutlineStyles(FOCUS.ring);

        expect(focusMisses(FOCUS.ring)).toEqual([]);
        expect(styles.some((style) => /solid$/.test(style)), styles.join('; ')).toBe(true);
    });

    it('reads no Tailwind variable that only an @property rule sets, so its ring and outline both draw in a shadow root', async () => {
        expect(await focusTailwindReads(FOCUS.ring)).toEqual([]);
    });
});

describe('the terminal colours', () => {
    const terminal = 'var(--docs-terminal)';

    it('agrees with the --docs-terminal default', () => {
        expect(TERMINAL_PALETTE.background).toBe(root['docs-terminal']);
    });

    it('keeps every token colour but the hidden lead-in at 4.5:1 on the terminal', () => {
        const tokens = Object.entries(TERMINAL_TOKEN_CLASSES)
            // The ⎿ lead-in is decoration, hidden from screen readers.
            .filter(([name]) => name !== 'lead')
            .map(([name, classes]) => [name, textColour(classes), 'docs-terminal', terminal] as [string, string, string, string]);

        expect(below(4.5, tokens)).toEqual([]);
    });

    it("keeps each line kind's text and every choice at 4.5:1 on the terminal", () => {
        const lines = Object.entries(lineStyle).map(
            ([kind, style]) => [`line ${kind}`, textColour(style.line), 'docs-terminal', terminal] as [string, string, string, string],
        );
        const choices = (
            [
                ['chosen', true, false],
                ['not chosen yet', false, false],
                ['not chosen', false, true],
            ] as const
        ).map(([name, on, off]) => [`choice ${name}`, textColour(choiceClass(on, off)), 'docs-terminal', terminal] as [string, string, string, string]);

        expect(below(4.5, [...lines, ...choices])).toEqual([]);
    });

    it('keeps the palette, for code coloured outside Tailwind, at 4.5:1 on its background', () => {
        const colours = Object.entries(TERMINAL_PALETTE)
            .filter(([name]) => name !== 'background')
            .map(([name, colour]) => [name, colour, 'background', TERMINAL_PALETTE.background] as [string, string, string, string]);

        expect(below(4.5, colours)).toEqual([]);
    });

    it('prints in its own colours, not light text on the white page', async () => {
        render(
            <TerminalWindow title="zsh" label="A terminal">
                <pre>loom</pre>
            </TerminalWindow>,
        );

        const classes = screen.getByRole('group', { name: 'A terminal' }).className.split(/\s+/);
        const css = await build(classes);

        expect(css).toMatch(/(?:^|[\s;{])print-color-adjust:\s*exact/);
        expect(css).toMatch(/-webkit-print-color-adjust:\s*exact/);
    });

    it('marks the selected tab of a window with tabs by more than colour, at 3:1 on the bar, and to screen readers', () => {
        const { WithTabsAndActions } = composeStories(terminalStories);

        render(<WithTabsAndActions />);

        const tabs = within(screen.getByRole('tablist')).getAllByRole('tab');
        const selected = tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true');
        const bar = 'var(--docs-terminal-bar)';

        expect(tabs.length).toBeGreaterThan(1);
        expect(selected).toHaveLength(1);
        expect(tabs.filter((tab) => tab.getAttribute('aria-selected') === 'false')).toHaveLength(tabs.length - 1);
        expect(selected[0]).toHaveClass('[border-bottom-style:solid]', '[border-bottom-width:2px]');
        expect(below(3, [['selected tab underline', borderColour(selected[0].className), 'docs-terminal-bar', bar]])).toEqual([]);
        expect(below(4.5, tabs.map((tab) => [`tab ${tab.textContent}`, textColour(tab.className), 'docs-terminal-bar', bar] as [string, string, string, string]))).toEqual([]);
    });

    it("draws the focus of a window's controls, its tabs and Copy, in the docs focus style", () => {
        const { WithTabsAndActions } = composeStories(terminalStories);

        render(<WithTabsAndActions />);

        const controls = [...within(screen.getByRole('tablist')).getAllByRole('tab'), screen.getByRole('button', { name: 'Copy' })];

        expect(controls.flatMap((control) => focusMisses(control.className).map((miss) => `${control.textContent}: ${miss}`))).toEqual([]);

        for (const control of controls) {
            expect(control).toHaveClass(...FOCUS.ring.split(' '));
        }
    });

    it("draws the story's tabpanel focus inside its edge, from no Tailwind variable that only an @property rule sets, so it shows in a shadow root", async () => {
        const { WithTabsAndActions } = composeStories(terminalStories);

        render(<WithTabsAndActions />);

        const panel = screen.getByRole('tabpanel');
        const css = optimize(await build(panel.className.split(/\s+/))).code;

        expect(await focusTailwindReads(panel.className)).toEqual([]);
        // The window clips what draws outside it, and the panel fills the window, so its focus is inset.
        expect(css).toMatch(/:focus-visible[^{}]*\{[^}]*outline-offset:\s*(?:-\d|calc\(\d+px \* -1\))/);
    });

    it("draws the story's tabpanel focus as a solid outline, which forced colours keep", async () => {
        const { WithTabsAndActions } = composeStories(terminalStories);

        render(<WithTabsAndActions />);

        const css = optimize(await build(screen.getByRole('tabpanel').className.split(/\s+/))).code;

        // Forced colours drop a box-shadow, but keep an outline.
        expect(css).toMatch(/:focus-visible[^{}]*\{[^}]*outline-style:\s*solid/);
    });

    it('keeps the title at 4.5:1 on the bar', () => {
        render(
            <TerminalWindow title="zsh" label="A terminal">
                <pre>loom</pre>
            </TerminalWindow>,
        );

        expect(below(4.5, [['title', textColour(screen.getByText('zsh').className), 'docs-terminal-bar', 'var(--docs-terminal-bar)']])).toEqual([]);
    });
});
