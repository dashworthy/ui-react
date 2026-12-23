import { useCallback, useMemo, useSyncExternalStore } from 'react';

import { useStored } from './stored';

/** Group title => whether the reader left it open. */
export type OpenGroups = Record<string, boolean>;

/**
 * Where a version keeps its sidebar's open groups. A site that shares its
 * origin with another site's docs names itself, such as `loom`, so the two
 * keep their choices apart.
 */
export function sidebarKey(version: string, site?: string): string {
    return site ? `docs-sidebar:${site}:${version}` : `docs-sidebar:${version}`;
}

/** Whether the reader left a group open: what is kept for its title, or open when nothing is. */
export function isKeptOpen(groups: OpenGroups, title: string): boolean {
    // Only the group's own entry: a title such as "constructor" must not read Object.prototype's.
    return Object.hasOwn(groups, title) ? groups[title] : true;
}

export function parseOpenGroups(raw: string | null): OpenGroups {
    if (raw === null) {
        return {};
    }

    try {
        const value: unknown = JSON.parse(raw);

        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
            return {};
        }

        return Object.fromEntries(
            Object.entries(value).filter(
                (entry): entry is [string, boolean] => typeof entry[1] === 'boolean',
            ),
        );
    } catch {
        return {};
    }
}

/**
 * The groups the reader opened or closed, from localStorage. Every copy of
 * the sidebar (desktop and mobile) follows a write. The server render and
 * hydration see none, so a page first renders with every group open, as
 * the server sent it, and the ones the reader closed follow.
 */
export function useOpenGroups(
    key: string,
): [OpenGroups, (title: string, open: boolean) => void] {
    const [raw, write] = useStored(key);
    const groups = useMemo(() => parseOpenGroups(raw), [raw]);

    const remember = useCallback(
        (title: string, open: boolean) => write(JSON.stringify({ ...groups, [title]: open })),
        [groups, write],
    );

    return [groups, remember];
}

/*
 * The page on which the reader closed the group that holds it, by sidebar
 * key. Every copy of the sidebar on the page, such as the desktop one and
 * the mobile one, reads and writes the same value, which lasts while any
 * copy is on the page and is forgotten when the last one goes. It is not
 * kept in localStorage: the current page's group opens on each new page.
 */
const closedOn = new Map<string, string>();
const closedOnListeners = new Set<() => void>();

function subscribeClosedOn(listener: () => void): () => void {
    closedOnListeners.add(listener);

    return () => {
        closedOnListeners.delete(listener);

        if (closedOnListeners.size === 0) {
            closedOn.clear();
        }
    };
}

/** The page on which the reader closed its own group, shared by every copy of the sidebar, and a setter. */
export function useClosedOn(key: string): [string | null, (page: string | null) => void] {
    const page = useSyncExternalStore(
        subscribeClosedOn,
        () => closedOn.get(key) ?? null,
        () => null,
    );
    const set = useCallback(
        (next: string | null) => {
            if (next === null) {
                closedOn.delete(key);
            } else {
                closedOn.set(key, next);
            }

            closedOnListeners.forEach((listener) => listener());
        },
        [key],
    );

    return [page, set];
}
