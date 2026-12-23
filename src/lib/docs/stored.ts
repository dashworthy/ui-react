import { useCallback, useSyncExternalStore } from 'react';

/*
 * A reader's choice kept in localStorage, such as a command card's mode or
 * a tutorial's finished steps. Every component that reads a key follows a
 * write to it, in this tab and in others. The server render and hydration
 * see no value, so a page first renders as the server sent it.
 */

/** Fired on this window when a value is written, so every reader follows. */
const CHANGE = 'docs-stored-change';

/** This page's latest writes, which stand in for localStorage where it is blocked. */
const written = new Map<string, string | null>();

function read(key: string): string | null {
    if (written.has(key)) {
        return written.get(key) ?? null;
    }

    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

function subscribe(onChange: () => void): () => void {
    // Another tab wrote: take its value over this page's own.
    const onStorage = (event: StorageEvent) => {
        if (event.key !== null) {
            written.delete(event.key);
        } else {
            written.clear();
        }

        onChange();
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener(CHANGE, onChange);

    return () => {
        window.removeEventListener('storage', onStorage);
        window.removeEventListener(CHANGE, onChange);
    };
}

/** Writes a value, or removes it with null. */
export function writeStored(key: string, value: string | null): void {
    written.set(key, value);

    try {
        if (value === null) {
            window.localStorage.removeItem(key);
        } else {
            window.localStorage.setItem(key, value);
        }
    } catch {
        // Storage is full or blocked: the value lasts until the next full page load.
    }

    window.dispatchEvent(new Event(CHANGE));
}

/**
 * Forgets this page's writes. For tests only: the ./docs entry leaves it out,
 * so only this repository's tests can import it, from this module.
 */
export function resetStored(): void {
    written.clear();
}

/** The raw value of a key (null on the server and before hydration), and a setter. */
export function useStored(
    key: string,
): [string | null, (value: string | null) => void] {
    const value = useSyncExternalStore(
        subscribe,
        () => read(key),
        () => null,
    );
    const write = useCallback(
        (next: string | null) => writeStored(key, next),
        [key],
    );

    return [value, write];
}
