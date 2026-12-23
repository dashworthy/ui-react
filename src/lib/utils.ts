import { clsx } from 'clsx';
import type { ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/*
 | Badge and Button draw their shadow and focus ring as arbitrary
 | `[box-shadow:…]` values, which draw in a shadow root, where Tailwind's
 | shadow and ring utilities draw nothing. tailwind-merge puts each
 | arbitrary property in a group of its own, so a host's `shadow-none`,
 | `ring-2` or `focus-visible:ring-4` would stay beside it, and lose to it.
 | Here a shadow, an inset shadow, a ring width and an inset ring width
 | conflict with a `[box-shadow:…]` under the same variants, both ways, so
 | the later class stays, as it did between the utilities. A colour alone
 | (`ring-primary`) sets no box-shadow, and conflicts with none.
 */
const BOX_SHADOW = 'arbitrary..box-shadow';
const BOX_SHADOW_UTILITIES = ['shadow', 'inset-shadow', 'ring-w', 'inset-ring-w'] as const;

const twMerge = extendTailwindMerge<typeof BOX_SHADOW>({
  extend: {
    conflictingClassGroups: {
      [BOX_SHADOW]: [...BOX_SHADOW_UTILITIES],
      ...Object.fromEntries(BOX_SHADOW_UTILITIES.map((group) => [group, [BOX_SHADOW]])),
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
