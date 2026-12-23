import { useCallback, useRef } from 'react';

/** What a tree item's ref gives back: how to let the item go. */
export type ItemCleanup = (() => void) | undefined;

/**
 * The tree's items by node id, for the keyboard to move focus to. `register`
 * is a tree item's ref: an item is let go when its element goes, as React
 * calls the cleanup the ref gives back, so a node gone from the run or
 * folded away holds nothing. An element that took the id's place in the
 * meantime stays.
 */
export function useTreeItems(): {
    items: ReadonlyMap<string, HTMLElement>;
    register: (id: string, element: HTMLElement | null) => ItemCleanup;
    focus: (id: string | undefined) => void;
} {
    const items = useRef(new Map<string, HTMLElement>());
    const register = useCallback((id: string, element: HTMLElement | null): ItemCleanup => {
        if (element === null) {
            return undefined;
        }

        items.current.set(id, element);

        return () => {
            if (items.current.get(id) === element) {
                items.current.delete(id);
            }
        };
    }, []);
    const focus = useCallback((id: string | undefined) => {
        if (id !== undefined) {
            items.current.get(id)?.focus();
        }
    }, []);

    return { items: items.current, register, focus };
}
