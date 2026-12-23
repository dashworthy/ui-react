import { useCallback, useMemo } from 'react';

import { useStored } from './stored';

/*
 * A tutorial's progress: the steps the reader marked done, kept in
 * localStorage under one key per page, so the step headings and the
 * "On this page" rail follow each other.
 */

/**
 * Where a tutorial keeps its finished steps. A site that shares its origin
 * with another site's docs names itself, such as `loom`, so the two keep
 * their progress apart.
 */
export function progressKey(version: string, page: string, site?: string): string {
    return site ? `docs-progress:${site}:${version}:${page}` : `docs-progress:${version}:${page}`;
}

/** The finished steps' ids, from what localStorage holds. */
export function parseProgress(raw: string | null): string[] {
    if (raw === null) {
        return [];
    }

    try {
        const value: unknown = JSON.parse(raw);

        return Array.isArray(value)
            ? value.filter((id): id is string => typeof id === 'string')
            : [];
    } catch {
        return [];
    }
}

/** A tutorial's finished steps, and a toggle for one step. */
export function useProgress(
    key: string | null,
): [string[], (id: string, done: boolean) => void] {
    const [raw, write] = useStored(key ?? 'docs-progress:none');
    const done = useMemo(
        () => (key === null ? [] : parseProgress(raw)),
        [key, raw],
    );
    const mark = useCallback(
        (id: string, finished: boolean) => {
            if (key === null) {
                return;
            }

            const next = done.filter((step) => step !== id);

            write(JSON.stringify(finished ? [...next, id] : next));
        },
        [key, done, write],
    );

    return [done, mark];
}
