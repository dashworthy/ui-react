import { describe, expect, it } from 'vitest';
import { cn } from './utils';

/*
 | Badge and Button draw their shadow and focus ring as arbitrary
 | `[box-shadow:…]` values. `cn` takes Tailwind's shadow, inset shadow,
 | ring width and inset ring width for one of those under the same
 | variants, and the later class stays, so a host's className still
 | replaces them. A colour alone is no box-shadow, and another variant is
 | another place.
 */
describe('cn and box-shadows', () => {
    it.each([
        ['shadow-none'],
        ['shadow-lg'],
        ['inset-shadow-sm'],
        ['ring-2'],
        ['ring'],
        ['inset-ring-2'],
    ])('takes %s for an earlier [box-shadow:…]', (later) => {
        expect(cn('[box-shadow:var(--button-shadow)]', later)).toBe(later);
    });

    it('takes a later [box-shadow:…] for a shadow or ring width', () => {
        expect(cn('shadow-sm ring-2', '[box-shadow:0_0_0_1px_red]')).toBe('[box-shadow:0_0_0_1px_red]');
    });

    it('takes them for each other under the same variants only', () => {
        expect(cn('focus-visible:[box-shadow:0_0_0_3px_red]', 'focus-visible:ring-4 focus-visible:ring-primary')).toBe(
            'focus-visible:ring-4 focus-visible:ring-primary',
        );
        expect(cn('focus-visible:[box-shadow:0_0_0_3px_red]', 'ring-2')).toBe('focus-visible:[box-shadow:0_0_0_3px_red] ring-2');
        expect(cn('[box-shadow:0_0_0_1px_red]', 'hover:shadow-lg')).toBe('[box-shadow:0_0_0_1px_red] hover:shadow-lg');
    });

    it('keeps a [box-shadow:…] beside a colour alone, and beside a variable it reads', () => {
        expect(cn('[box-shadow:0_0_0_1px_red]', 'ring-primary shadow-red-500')).toBe('[box-shadow:0_0_0_1px_red] ring-primary shadow-red-500');
        expect(cn('[--button-shadow:0_1px_2px_0_#0000000d] [box-shadow:var(--button-shadow)]')).toBe(
            '[--button-shadow:0_1px_2px_0_#0000000d] [box-shadow:var(--button-shadow)]',
        );
    });
});
