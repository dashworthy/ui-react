import { Loader2Icon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useUiAdapter } from '../../adapter';
import { formatDateCell, momentMs } from '../../lib/grid/cell-format';
import { rejectionMessage } from '../../lib/rejection-message';
import { cn } from '../../lib/utils';
import { relativeTime, useMinuteClock } from '../../lib/versions/relative-time';
import { Badge } from '../badge';
import { Button } from '../button';
import { Checkbox } from '../checkbox';
import { ReasonDialog } from '../reason-dialog';

/**
 * A moment as the host has it: an ISO 8601 string (no offset is UTC), epoch
 * milliseconds (never seconds) or a Date. One that cannot be read, or that a
 * Date cannot hold, is left out.
 */
export type VersionMoment = string | number | Date;

/** One saved version: its number, who saved it, when and why, and how many runs used it. */
export type VersionItem = {
    number: number;
    author: string;
    savedAt: VersionMoment;
    reason: string;
    /** How many runs used this version; left out, the history shows no count. */
    runCount?: number;
};

/** One move of the published pointer: a publish, or a roll back to an older version. */
export type PointerMove = {
    kind: 'publish' | 'rollback';
    /** The version that was published before; null for the first publish. */
    from: number | null;
    to: number;
    by: string;
    at: VersionMoment;
    reason: string;
};

export type VersionHistoryProps = {
    versions: readonly VersionItem[];
    /** The list's heading; `Versions` when absent. */
    heading?: string;
    /** The heading's level; the publishing history's is one below it. 2 when absent. */
    headingLevel?: 2 | 3 | 4 | 5;
    /**
     * The published version's number, null when none is published yet. Leave
     * it out for something with no published pointer, such as a worker or a
     * prompt: the history then marks no version and offers no publish or roll back.
     */
    published?: number | null;
    /**
     * Each move of the published pointer, in any order; left out, no publishing
     * history shows. Moves at the same moment show latest given first, so send
     * them oldest first.
     */
    pointerLog?: readonly PointerMove[];
    onView?: (version: VersionItem) => void;
    /** Compares two picked versions, the older first. */
    onCompare?: (older: VersionItem, newer: VersionItem) => void;
    /** Publishes a version newer than the published one; a rejection's message shows in the dialog. */
    onPublish?: (version: VersionItem, reason: string) => PromiseLike<unknown> | void;
    /** Rolls the pointer back to an older version; a rejection's message shows in the dialog. */
    onRollback?: (version: VersionItem, reason: string) => PromiseLike<unknown> | void;
    /** The host's message about the reason, such as Inertia's `errors.reason`. */
    reasonError?: string | null;
    reasonMinLength?: number;
    reasonMaxLength?: number;
    /** More, older versions can be loaded. */
    hasMore?: boolean;
    /**
     * Loads older versions. Resolve once they are in `versions`: focus then
     * moves to the first of them. A rejection's message shows by the button.
     * Any thenable will do.
     */
    onLoadMore?: () => PromiseLike<unknown> | void;
    /**
     * The time relative times are counted from. When absent, the real time,
     * read once the list has mounted and then each minute; until then only the
     * date and time show, so a server render and its hydration agree. A
     * client-only app's first paint also shows no relative times: pass `now`
     * to show them on it.
     */
    now?: Date;
    className?: string;
};

type Action = { kind: 'publish' | 'rollback'; version: VersionItem };

/** Whether `value` can be awaited as a promise: a promise from any realm, or any thenable. */
const isThenable = (value: unknown): value is PromiseLike<unknown> =>
    typeof (value as { then?: unknown } | null | undefined)?.then === 'function';

/** "No runs", "1 run" or "4 runs". */
function runs(count: number): string {
    if (count === 0) {
        return 'No runs';
    }

    return count === 1 ? '1 run' : `${count} runs`;
}

function Heading({ level, id, children }: { level: number; id: string; children: ReactNode }) {
    const Tag = `h${level}` as 'h2';

    return (
        <Tag id={id} className="text-base font-semibold">
            {children}
        </Tag>
    );
}

/**
 * When a moment was: how long ago (once there is a time to count from), and
 * the date and time in the adapter's timezone. Nothing for a moment it cannot read.
 */
function When({ at, now, timeZone }: { at: VersionMoment; now: number | null; timeZone: string }) {
    const ms = momentMs(at);

    if (ms === null) {
        return null;
    }

    const iso = new Date(ms).toISOString();

    return (
        <>
            {now !== null && ` · ${relativeTime(ms, now)}`}
            {' · '}
            <time dateTime={iso}>{formatDateCell(iso, 'datetime', { timeZone })}</time>
        </>
    );
}

/**
 * The saved versions of something kept in numbered versions (a worker, a
 * prompt, a flow), newest first: who saved each, when and why, and how many
 * runs used it. With a published pointer it marks the published version and
 * the drafts newer than it, and can publish or roll back, each saying why.
 * There is no delete: a version a run used is kept.
 *
 * Needs a `UiAdapterProvider` above it, for the timezone it shows dates in.
 */
export function VersionHistory({
    versions,
    heading = 'Versions',
    headingLevel = 2,
    published,
    pointerLog,
    onView,
    onCompare,
    onPublish,
    onRollback,
    reasonError = null,
    reasonMinLength,
    reasonMaxLength,
    hasMore = false,
    onLoadMore,
    now,
    className,
}: VersionHistoryProps) {
    const id = useId();
    const { timezone } = useUiAdapter();
    const nowMs = useMinuteClock(now);
    const [pickedState, setPicked] = useState<number[]>([]);
    const [action, setAction] = useState<Action | null>(null);
    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    // Counts the loads that have settled; the effect after each one moves focus and forgets the load.
    const [loadsSettled, setLoadsSettled] = useState(0);
    const rows = useRef(new Map<number, HTMLLIElement>());
    const acted = useRef(false);
    // How many versions there were when more were asked for: the first new one takes focus.
    const loadedFrom = useRef<number | null>(null);

    const sorted = [...versions].sort((a, b) => b.number - a.number);
    const listed = new Set(sorted.map((version) => version.number));
    // A pick whose version has left the list is dropped, so it does not come back picked.
    const picked = pickedState.filter((number) => listed.has(number));
    const hasPointer = published !== undefined;
    const pickedVersions = sorted.filter((version) => picked.includes(version.number)).reverse();

    useEffect(() => {
        setPicked((current) => {
            const kept = current.filter((number) => listed.has(number));

            return kept.length === current.length ? current : kept;
        });
    }, [versions]);

    useEffect(() => {
        const from = loadedFrom.current;
        loadedFrom.current = null;

        if (from !== null && sorted.length > from) {
            rows.current.get(sorted[from].number)?.focus();
        }
    }, [loadsSettled]);

    const loadMore = async () => {
        if (onLoadMore === undefined) {
            return;
        }

        loadedFrom.current = sorted.length;
        setLoadError(null);

        try {
            const answer = onLoadMore();

            if (isThenable(answer)) {
                setLoading(true);
                await answer;
            }
        } catch (rejection) {
            setLoadError(rejectionMessage(rejection, "Couldn't load more versions. Try again."));
        } finally {
            setLoading(false);
            setLoadsSettled((count) => count + 1);
        }
    };

    const togglePick = (number: number, on: boolean) =>
        setPicked(on ? [...picked, number].slice(-2) : picked.filter((n) => n !== number));

    const compareHint =
        pickedVersions.length === 2
            ? `Version ${pickedVersions[0].number} and version ${pickedVersions[1].number} picked.`
            : pickedVersions.length === 1
              ? `Version ${pickedVersions[0].number} picked. Pick one more to compare.`
              : 'Pick two versions to compare.';

    const listName = `${id}-heading`;
    const logName = `${id}-log`;

    return (
        <section aria-labelledby={listName} className={cn('grid gap-4', className)}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Heading level={headingLevel} id={listName}>
                    {heading}
                </Heading>
                {onCompare !== undefined && (
                    <div className="flex items-center gap-2">
                        <p id={`${id}-compare-hint`} className="text-sm text-muted-foreground">
                            {compareHint}
                        </p>
                        <Button
                            size="sm"
                            variant="outline"
                            disabled={pickedVersions.length !== 2}
                            aria-describedby={`${id}-compare-hint`}
                            onClick={() => onCompare(pickedVersions[0], pickedVersions[1])}
                        >
                            Compare
                        </Button>
                    </div>
                )}
            </div>

            {sorted.length === 0 ? (
                <p className="text-sm text-muted-foreground">No versions yet.</p>
            ) : (
                <ol aria-labelledby={listName} aria-busy={loading} className="grid gap-2">
                    {sorted.map((version) => {
                        const isPublished = hasPointer && version.number === published;
                        const isDraft = hasPointer && (published === null || version.number > published);
                        const canPublish = onPublish !== undefined && isDraft;
                        const canRollback =
                            onRollback !== undefined && hasPointer && published !== null && version.number < published;
                        const isPicked = picked.includes(version.number);

                        return (
                            <li
                                key={version.number}
                                ref={(row) => {
                                    if (row === null) {
                                        rows.current.delete(version.number);
                                    } else {
                                        rows.current.set(version.number, row);
                                    }
                                }}
                                tabIndex={-1}
                                className="grid gap-1 rounded-md border p-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            >
                                <div className="flex flex-wrap items-center gap-2">
                                    {onCompare !== undefined && (
                                        <Checkbox
                                            aria-label={`Compare version ${version.number}`}
                                            checked={isPicked}
                                            disabled={!isPicked && picked.length === 2}
                                            onCheckedChange={(on) => togglePick(version.number, on === true)}
                                        />
                                    )}
                                    <span className="font-medium">Version {version.number}</span>
                                    {isPublished && <Badge variant="success">Published</Badge>}
                                    {isDraft && <Badge variant="outline">Draft</Badge>}
                                </div>
                                <p className="text-sm text-muted-foreground">
                                    Saved by {version.author}
                                    <When at={version.savedAt} now={nowMs} timeZone={timezone} />
                                    {version.runCount !== undefined && ` · ${runs(version.runCount)}`}
                                </p>
                                {version.reason.trim() !== '' && (
                                    <p className="text-sm break-words whitespace-pre-wrap">{version.reason}</p>
                                )}
                                {(onView !== undefined || canPublish || canRollback) && (
                                    <div className="flex flex-wrap gap-2 pt-1">
                                        {onView !== undefined && (
                                            <Button size="sm" variant="outline" onClick={() => onView(version)}>
                                                View<span className="sr-only"> version {version.number}</span>
                                            </Button>
                                        )}
                                        {canPublish && (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => setAction({ kind: 'publish', version })}
                                            >
                                                Publish<span className="sr-only"> version {version.number}</span>
                                            </Button>
                                        )}
                                        {canRollback && (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => setAction({ kind: 'rollback', version })}
                                            >
                                                Roll back<span className="sr-only"> to version {version.number}</span>
                                            </Button>
                                        )}
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ol>
            )}

            {hasMore && onLoadMore !== undefined && (
                <div className="grid justify-items-start gap-2">
                    <Button variant="outline" size="sm" disabled={loading} onClick={() => void loadMore()}>
                        {loading && <Loader2Icon aria-hidden className="animate-spin" />}
                        Load more versions
                    </Button>
                    {loadError !== null && (
                        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                            {loadError}
                        </p>
                    )}
                </div>
            )}

            {pointerLog !== undefined && (
                <section aria-labelledby={logName} className="grid gap-2">
                    <Heading level={headingLevel + 1} id={logName}>
                        Publishing history
                    </Heading>
                    {pointerLog.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No version has been published.</p>
                    ) : (
                        <ol className="grid gap-2">
                            {pointerLog
                                .map((move, index) => ({ move, index, ms: momentMs(move.at) ?? -Infinity }))
                                // Newest first; at the same moment (or none), the one given later first.
                                .sort((a, b) => b.ms - a.ms || b.index - a.index)
                                .map(({ move, index }) => (
                                    <li key={index} className="grid gap-1 text-sm">
                                        <span className="font-medium">
                                            {move.kind === 'publish'
                                                ? `Published version ${move.to}`
                                                : `Rolled back to version ${move.to}`}
                                            {move.from !== null && ` (was version ${move.from})`}
                                        </span>
                                        <span className="text-muted-foreground">
                                            by {move.by}
                                            <When at={move.at} now={nowMs} timeZone={timezone} />
                                        </span>
                                        {move.reason.trim() !== '' && (
                                            <span className="break-words whitespace-pre-wrap">{move.reason}</span>
                                        )}
                                    </li>
                                ))}
                        </ol>
                    )}
                </section>
            )}

            {action !== null && (
                <ReasonDialog
                    open
                    onOpenChange={(open) => {
                        if (!open) {
                            setAction(null);
                        }
                    }}
                    title={
                        action.kind === 'publish'
                            ? `Publish version ${action.version.number}`
                            : `Roll back to version ${action.version.number}`
                    }
                    confirmLabel={
                        action.kind === 'publish'
                            ? `Publish version ${action.version.number}`
                            : `Roll back to version ${action.version.number}`
                    }
                    description={
                        published === null || published === undefined
                            ? `Version ${action.version.number} becomes the published version.`
                            : `Version ${action.version.number} replaces version ${published} as the published version.`
                    }
                    variant={action.kind === 'rollback' ? 'destructive' : 'default'}
                    minLength={reasonMinLength}
                    maxLength={reasonMaxLength}
                    error={reasonError}
                    onConfirm={async (reason) => {
                        const send = action.kind === 'publish' ? onPublish : onRollback;

                        await send?.(action.version, reason);
                        acted.current = true;
                    }}
                    onCloseAutoFocus={(event) => {
                        // After a publish or roll back the button may be gone: focus goes to the version's row.
                        if (acted.current) {
                            acted.current = false;
                            event.preventDefault();
                            rows.current.get(action.version.number)?.focus();
                        }
                    }}
                />
            )}
        </section>
    );
}
