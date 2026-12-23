import { resolve } from 'node:path';
import { compile, optimize } from '@tailwindcss/node';

/*
 * For tests: which CSS rule sets a property of an element, as a browser
 * chooses it. The classes of a rendered tree are compiled as a site compiles
 * them, after Tailwind, the theme and docs.css. The rules that match the
 * element are ranked by !important, layer, specificity and order. Rules
 * inside @media and @keyframes are left out, and so are pseudo-elements.
 * jsdom never matches a state such as :hover.
 */

export type Declaration = { property: string; value: string; important: boolean };

export type CssRule = {
    selector: string;
    /** The cascade layer the rule is in, or null for none. */
    layer: string | null;
    declarations: Declaration[];
};

export type Stylesheet = {
    rules: CssRule[];
    /** The layers, first to last, as the stylesheet orders them. */
    layers: string[];
};

/** The declaration that wins for an element, and the rule it is in. */
export type Winner = Declaration & { selector: string };

type Specificity = [number, number, number];

let compiler: ReturnType<typeof compile> | undefined;

/** Tailwind as a site sets it up: its own CSS, then the theme, then docs.css. */
function site(): ReturnType<typeof compile> {
    return compile("@import 'tailwindcss';\n@import './theme.css';\n@import './docs.css';\n", {
        base: resolve(__dirname, '../..'),
        onDependency: () => {},
    });
}

/** Every class in a tree, its root's included. */
function classesIn(root: Element): string[] {
    const names = new Set<string>();

    for (const element of [root, ...root.querySelectorAll('*')]) {
        for (const name of element.classList) {
            names.add(name);
        }
    }

    return [...names];
}

/** The CSS a site builds for the classes in a tree, and for `extra` classes. */
export async function stylesheetFor(root: Element, extra: string[] = []): Promise<Stylesheet> {
    compiler ??= site();

    return parse(optimize((await compiler).build([...classesIn(root), ...extra])).code);
}

/** The classes of a tree that Tailwind draws nothing for, but those in `markers`, such as `not-prose`. */
export async function unknownClasses(root: Element, markers: string[] = []): Promise<string[]> {
    // A compiler of its own: each build adds its classes to those of the builds before it.
    const built = await site();
    let before = built.build([]);

    return classesIn(root).filter((name) => {
        const after = built.build([name]);
        const drawn = after !== before;

        before = after;

        return !drawn && !markers.includes(name);
    });
}

/** Splits a selector list, or a function's arguments, at their top-level commas. */
function alternatives(list: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let quote: string | null = null;
    let current = '';

    for (let at = 0; at < list.length; at++) {
        const char = list[at];

        if (char === '\\') {
            current += char + (list[at + 1] ?? '');
            at++;
            continue;
        }

        if (quote) {
            quote = char === quote ? null : quote;
        } else if (char === '"' || char === "'") {
            quote = char;
        } else if (char === '(' || char === '[') {
            depth++;
        } else if (char === ')' || char === ']') {
            depth--;
        } else if (char === ',' && depth === 0) {
            parts.push(current.trim());
            current = '';
            continue;
        }

        current += char;
    }

    parts.push(current.trim());

    return parts.filter((part) => part !== '');
}

function add(first: Specificity, second: Specificity): Specificity {
    return [first[0] + second[0], first[1] + second[1], first[2] + second[2]];
}

function compare(first: number[], second: number[]): number {
    for (let at = 0; at < first.length; at++) {
        if (first[at] !== second[at]) {
            return first[at] - second[at];
        }
    }

    return 0;
}

function highest(all: Specificity[]): Specificity {
    return all.reduce<Specificity>((best, next) => (compare(next, best) > 0 ? next : best), [0, 0, 0]);
}

/** The specificity of one complex selector, as Selectors Level 4 counts it. */
export function specificity(selector: string): Specificity {
    let result: Specificity = [0, 0, 0];
    let at = 0;

    const identifier = () => {
        let name = '';

        while (at < selector.length) {
            const char = selector[at];

            if (char === '\\') {
                name += selector[at + 1] ?? '';
                at += 2;
            } else if (/[\w-]/.test(char) || char.charCodeAt(0) > 127) {
                name += char;
                at++;
            } else {
                break;
            }
        }

        return name;
    };

    // What a function holds, from its ( to its ), leaving `at` after the ).
    const argument = () => {
        const start = at + 1;
        let depth = 0;

        for (; at < selector.length; at++) {
            const char = selector[at];

            if (char === '\\') {
                at++;
            } else if (char === '(') {
                depth++;
            } else if (char === ')' && --depth === 0) {
                at++;

                return selector.slice(start, at - 1);
            }
        }

        return selector.slice(start);
    };

    while (at < selector.length) {
        const char = selector[at];

        if (char === '#') {
            at++;
            identifier();
            result = add(result, [1, 0, 0]);
        } else if (char === '.') {
            at++;
            identifier();
            result = add(result, [0, 1, 0]);
        } else if (char === '[') {
            let quote: string | null = null;

            for (at++; at < selector.length; at++) {
                const inner = selector[at];

                if (inner === '\\') {
                    at++;
                } else if (quote) {
                    quote = inner === quote ? null : quote;
                } else if (inner === '"' || inner === "'") {
                    quote = inner;
                } else if (inner === ']') {
                    at++;
                    break;
                }
            }

            result = add(result, [0, 1, 0]);
        } else if (char === ':' && selector[at + 1] === ':') {
            at += 2;
            identifier();

            if (selector[at] === '(') {
                argument();
            }

            result = add(result, [0, 0, 1]);
        } else if (char === ':') {
            at++;

            const name = identifier().toLowerCase();

            if (selector[at] === '(') {
                const inner = argument();

                if (['is', 'not', 'has', 'matches'].includes(name)) {
                    result = add(result, highest(alternatives(inner).map(specificity)));
                } else if (name !== 'where') {
                    result = add(result, [0, 1, 0]);
                }
            } else {
                result = add(result, ['before', 'after', 'first-line', 'first-letter'].includes(name) ? [0, 0, 1] : [0, 1, 0]);
            }
        } else if (/[a-z]/i.test(char)) {
            identifier();
            result = add(result, [0, 0, 1]);
        } else {
            at++;
        }
    }

    return result;
}

/** The declarations of a rule's body. */
function declarations(body: string): Declaration[] {
    const parts: string[] = [];
    let depth = 0;
    let current = '';

    for (const char of body) {
        depth += char === '(' ? 1 : char === ')' ? -1 : 0;

        if (char === ';' && depth === 0) {
            parts.push(current);
            current = '';
        } else {
            current += char;
        }
    }

    parts.push(current);

    return parts.flatMap((part) => {
        const colon = part.indexOf(':');

        if (colon < 1) {
            return [];
        }

        const value = part.slice(colon + 1).trim();
        const important = value.endsWith('!important');

        return [
            {
                property: part.slice(0, colon).trim(),
                value: important ? value.slice(0, -'!important'.length).trim() : value,
                important,
            },
        ];
    });
}

/** The style rules of compiled CSS, in order, with their layers; those in @media or @keyframes left out. */
function parse(css: string): Stylesheet {
    const rules: CssRule[] = [];
    const layers: string[] = [];
    const open: string[] = [];
    let text = '';

    const note = (layer: string) => {
        if (layer !== '' && !layers.includes(layer)) {
            layers.push(layer);
        }
    };

    for (const char of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
        if (char === '{') {
            open.push(text.trim());
            text = '';
        } else if (char === '}') {
            const prelude = open.pop() ?? '';

            if (prelude.startsWith('@layer')) {
                note(prelude.slice('@layer'.length).trim());
            } else if (!prelude.startsWith('@') && !open.some((block) => /^@(media|keyframes|container)/.test(block))) {
                const layer = open.filter((block) => block.startsWith('@layer')).pop();

                rules.push({
                    selector: prelude.replace(/\s+/g, ' '),
                    layer: layer === undefined ? null : layer.slice('@layer'.length).trim(),
                    declarations: declarations(text),
                });
            }

            text = '';
        } else if (char === ';' && (open.length === 0 || open[open.length - 1].startsWith('@'))) {
            // A statement, such as `@layer theme, base, components, utilities;`.
            const statement = text.trim();

            if (statement.startsWith('@layer')) {
                statement.slice('@layer'.length).split(',').forEach((layer) => note(layer.trim()));
            }

            text = '';
        } else {
            text += char;
        }
    }

    return { rules, layers };
}

function matches(element: Element, selector: string): boolean {
    try {
        return element.matches(selector);
    } catch {
        return false;
    }
}

/**
 * The declaration that sets one of `properties` on an element, as a browser
 * chooses it, or null when no rule sets them. List a property with the
 * shorthands that set it, such as `margin-top`, `margin-block` and `margin`.
 */
export function winner(element: Element, properties: string[], sheet: Stylesheet): Winner | null {
    let best: Winner | null = null;
    let rank: number[] = [];

    sheet.rules.forEach((rule, order) => {
        const declared = rule.declarations.filter((declaration) => properties.includes(declaration.property));

        if (declared.length === 0) {
            return;
        }

        const matching = alternatives(rule.selector).filter((one) => !one.includes('::') && matches(element, one));

        if (matching.length === 0) {
            return;
        }

        const weight = highest(matching.map(specificity));
        const layer = rule.layer === null ? sheet.layers.length : sheet.layers.indexOf(rule.layer);

        declared.forEach((declaration, place) => {
            // An !important declaration in an earlier layer beats one in a later layer.
            const next = [declaration.important ? 1 : 0, declaration.important ? -layer : layer, ...weight, order, place];

            if (best === null || compare(next, rank) >= 0) {
                best = { ...declaration, selector: rule.selector };
                rank = next;
            }
        });
    });

    return best;
}
