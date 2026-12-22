import { useCallback, useMemo } from 'react';

import { useStored } from './stored';

/** Group title => whether the reader left it open. */
export type OpenGroups = Record<string, boolean>;

/** Where a version keeps its sidebar's open groups. */
export function sidebarKey(version: string): string {
    return `docs-sidebar:${version}`;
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
