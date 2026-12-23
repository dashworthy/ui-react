import { describe, expect, it } from 'vitest';
import { cn } from '../lib/utils';
import { buildTailwind, cssRules, variantOf } from '../test-tailwind';
import { badgeVariants } from './badge';
import { buttonVariants } from './button';

/*
 | Badge and Button draw their shadow and focus ring as arbitrary
 | `[box-shadow:…]` values, which a shadow root draws. A host's own
 | `shadow-*`, `ring-*` or `focus-visible:ring-*` in className still takes
 | their place, as it did when they were Tailwind's shadow and ring
 | utilities: `cn` takes either kind for the other under the same variants.
 | Each case merges the classes as the component does, compiles them with
 | Tailwind and the theme, and finds the class whose rule sets the property
 | last under the variant: the one the browser draws. (Round 3's review
 | probe, review/pr28-rr3-probes/overrides.test.ts.)
 */

/** A selector with its escapes undone. */
const unescape = (selector: string) =>
    selector.replace(/\\([0-9a-fA-F]{1,6}) ?/g, (_match, hex: string) => String.fromCodePoint(parseInt(hex, 16))).replace(/\\(.)/g, '$1');

/** The class whose rule, under `variant` ('' or 'focus-visible:'), sets `property` last in the compiled CSS. */
async function winner(classes: string, property: string, variant = ''): Promise<string | null> {
    const list = classes.split(/\s+/).filter(Boolean).filter((name) => variantOf(name) === variant);
    let last: string | null = null;

    for (const rule of cssRules(await buildTailwind(list))) {
        for (const name of list) {
            const selector = `.${name}${variant === 'focus-visible:' ? ':focus-visible' : ''}`;

            if (unescape(rule.selector) === selector && rule.body.split(';').some((declaration) => declaration.trim().startsWith(`${property}:`))) {
                last = name;
            }
        }
    }

    return last;
}

describe('A host’s classes on Button and Badge', () => {
    it.each(['default', 'destructive', 'outline', 'secondary'] as const)('lets shadow-none take the %s button’s shadow off', async (variant) => {
        expect(await winner(cn(buttonVariants({ variant, className: 'shadow-none' })), 'box-shadow')).toBe('shadow-none');
    });

    it('lets shadow-lg replace the default button’s shadow', async () => {
        expect(await winner(cn(buttonVariants({ className: 'shadow-lg' })), 'box-shadow')).toBe('shadow-lg');
    });

    it('draws a ring-2 a host puts on an outline button at rest', async () => {
        expect(await winner(cn(buttonVariants({ variant: 'outline', className: 'ring-2 ring-primary' })), 'box-shadow')).toBe('ring-2');
    });

    it('draws a host’s own focus ring on the default button', async () => {
        expect(
            await winner(cn(buttonVariants({ className: 'focus-visible:ring-4 focus-visible:ring-primary' })), 'box-shadow', 'focus-visible:'),
        ).toBe('focus-visible:ring-4');
    });

    it('draws a host’s own focus ring on a badge', async () => {
        expect(
            await winner(cn(badgeVariants({ variant: 'outline' }), 'focus-visible:ring-4 focus-visible:ring-primary'), 'box-shadow', 'focus-visible:'),
        ).toBe('focus-visible:ring-4');
    });

    /* A colour alone sets no box-shadow: the README gives the variable to set, which takes the place of a variant's own. */
    it('lets a host recolour the focus ring of a destructive button through --button-ring', () => {
        const merged = cn(buttonVariants({ variant: 'destructive', className: 'focus-visible:[--button-ring:var(--color-primary)]' })).split(' ');
        const set = merged.filter((name) => name.startsWith('focus-visible:[--button-ring:'));

        expect(set).toEqual(['focus-visible:[--button-ring:var(--color-primary)]']);
        expect(merged.filter((name) => name.startsWith('focus-visible:[box-shadow:'))).toHaveLength(1);
    });

    it.each([
        ['badge', () => cn(badgeVariants({ variant: 'outline' }), 'border-0'), '0'],
        ['badge', () => cn(badgeVariants({ variant: 'outline' }), 'border-2'), '2px'],
        ['outline button', () => cn(buttonVariants({ variant: 'outline', className: 'border-0' })), '0'],
        ['outline button', () => cn(buttonVariants({ variant: 'outline', className: 'border-2' })), '2px'],
    ])('keeps a host’s border width on the %s (%s)', async (_what, classes, expected) => {
        const merged = classes();

        expect(await winner(merged, 'border-width')).toBe(`border-${expected === '0' ? '0' : '2'}`);
        expect(merged.split(' ')).not.toContain('border');
    });

    it.each([
        ['badge', () => cn(badgeVariants({ variant: 'outline' }), 'border-dashed')],
        ['outline button', () => cn(buttonVariants({ variant: 'outline', className: 'border-dashed' }))],
    ])('keeps a host’s border style on the %s', async (_what, classes) => {
        expect(await winner(classes(), 'border-style')).toBe('border-dashed');
    });
});
