import { useCallback, useMemo } from 'react';

import { useStored } from './stored';

/*
 * The tabs chosen on the docs, shared by every tabbed block: pick TypeScript
 * on one block, and each block with a TypeScript tab shows it. The labels
 * are kept newest first, so choosing "The script" on another block does not
 * lose TypeScript. They are kept in localStorage, so they hold on every page.
 */

/** Where the chosen labels are kept: a JSON array, newest first. */
export const TAB_CHOICE_KEY = 'docs-tabs';
const KEEP = 12;
const NONE: readonly string[] = [];

/** The labels a stored value holds; none when it is missing or not a list. */
function labelsOf(stored: string | null): readonly string[] {
    if (stored === null) {
        return NONE;
    }

    try {
        const labels: unknown = JSON.parse(stored);

        return Array.isArray(labels)
            ? labels.filter((label): label is string => typeof label === 'string')
            : NONE;
    } catch {
        return NONE;
    }
}

/**
 * The labels chosen, newest first, and a function that chooses a tab's label
 * for every block on the site. The server knows none, so the first tab shows.
 */
export function useChosenTabs(): [readonly string[], (label: string) => void] {
    const [stored, write] = useStored(TAB_CHOICE_KEY);
    const chosen = useMemo(() => labelsOf(stored), [stored]);
    const choose = useCallback(
        (label: string) =>
            write(
                JSON.stringify(
                    [label, ...chosen.filter((each) => each !== label)].slice(0, KEEP),
                ),
            ),
        [chosen, write],
    );

    return [chosen, choose];
}

/** The place of the tab to show: the newest chosen label the block has, else its own. */
export function shownTab(
    labels: readonly (string | null | undefined)[],
    chosenLabels: readonly string[],
    own: number,
): number {
    for (const label of chosenLabels) {
        const at = labels.indexOf(label);

        if (at >= 0) {
            return at;
        }
    }

    return own;
}
