import { Loader2Icon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useUiAdapter } from '../../adapter';
import { formatDateCell, momentMs } from '../../lib/grid/cell-format';
import { rejectionMessage } from '../../lib/rejection-message';
import { cn } from '../../lib/utils';
import { relativeTime, useMinuteClock } from '../../lib/versions/relative-time';
import { visibleText } from '../../lib/visible-text';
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

/** What `onPublish` and `onRollback` get with the version and the reason. */
export type VersionActionContext = {
    /**
     * The published version's number the dialog names, null for none: as the
     * dialog opened, or as a refusal last said when `published` moved while it
     * was open. Send it so the server can refuse the move if the pointer has
     * moved since (a compare-and-set), and reject that refusal with words.
     */
    from: number | null;
    /**
     * Aborts when the user abandons the send with Cancel, Escape or the close
     * button. Abort the request with it, or drop its late result:
     * `if (!signal.aborted) setErrors(…)`.
     */
    signal: AbortSignal;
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
    /**
     * Publishes a version newer than the published one. A rejection's message
     * shows in the dialog, as `ReasonDialog`'s `onConfirm` describes; so does a
     * confirm the version no longer allows, or one made after `published` moved,
     * which sends nothing.
     */
    onPublish?: (version: VersionItem, reason: string, context: VersionActionContext) => PromiseLike<unknown> | void;
    /** Rolls the pointer back to an older version; as `onPublish`. */
    onRollback?: (version: VersionItem, reason: string, context: VersionActionContext) => PromiseLike<unknown> | void;
    /**
     * The host's message about the reason, such as Inertia's `errors.reason`.
     * A change reaches only the dialog open as it changes, once that dialog
     * has sent: a message set before then, such as one that comes late from an
     * abandoned send, never shows in it.
     */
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

/** A publish or roll back whose dialog is open, with the published version as it opened. */
type Action = { kind: 'publish' | 'rollback'; version: VersionItem; from: number | null };

const LOAD_FAILED = "Couldn't load more versions. Try again.";

/** Whether `value` can be awaited as a promise: a promise from any realm, or any thenable. */
const isThenable = (value: unknown): value is PromiseLike<unknown> =>
    typeof (value as { then?: unknown } | null | undefined)?.then === 'function';

/**
 * A version number as drawn: always a number, so a host's unchecked string cannot carry a direction
 * mark or other words into a label or a sentence.
 */
function numberText(number: number): string {
    return String(Number(number));
}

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
    // The host's message as last drawn, and the open action's share of it: only a change once it has sent.
    const [errorSeen, setErrorSeen] = useState(reasonError);
    const [actionError, setActionError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    // Counts the loads that have settled; the effect after each one moves focus and forgets the load.
    const [loadsSettled, setLoadsSettled] = useState(0);
    const rows = useRef(new Map<number, HTMLLIElement>());
    const acted = useRef(false);
    // Whether the open action has sent: before then, a change of the host's message is another send's.
    const actionSent = useRef(false);
    // How many versions there were when more were asked for: the first new one takes focus.
    const loadedFrom = useRef<number | null>(null);

    const sorted = [...versions].sort((a, b) => b.number - a.number);
    const listed = new Set(sorted.map((version) => version.number));
    // A pick whose version has left the list is dropped, so it does not come back picked.
    const picked = pickedState.filter((number) => listed.has(number));
    const hasPointer = published !== undefined;
    // Publish is offered on a draft, roll back on a version older than the published one.
    const isDraft = (number: number) => hasPointer && (published === null || number > published);
    const isOlder = (number: number) => hasPointer && published !== null && number < published;

    if (reasonError !== errorSeen) {
        setErrorSeen(reasonError);
        setActionError(action !== null && actionSent.current ? reasonError : null);
    }

    const startAction = (kind: Action['kind'], version: VersionItem) => {
        acted.current = false;
        actionSent.current = false;
        setActionError(null);
        setAction({ kind, version, from: published ?? null });
    };

    /** Whether the host still offers an action on a version, as its row's buttons show. */
    const offers = (kind: Action['kind'], number: number) =>
        kind === 'publish' ? onPublish !== undefined && isDraft(number) : onRollback !== undefined && isOlder(number);

    /** Sends the open action, if the version still allows it and the host still offers it. */
    const confirmAction = async ({ kind, version, from }: Action, reason: string, signal: AbortSignal) => {
        const send = kind === 'publish' ? onPublish : onRollback;

        if (send === undefined) {
            throw new Error(
                kind === 'publish'
                    ? `Version ${numberText(version.number)} can no longer be published here.`
                    : `Version ${numberText(version.number)} can no longer be rolled back to here.`,
            );
        }

        if (kind === 'publish' ? !isDraft(version.number) : !isOlder(version.number)) {
            throw new Error(
                kind === 'publish'
                    ? `Version ${numberText(version.number)} is no longer newer than the published version.`
                    : `Version ${numberText(version.number)} is no longer older than the published version.`,
            );
        }

        // The pointer moved, but the action still makes sense: the dialog now says what it replaces,
        // and the next Confirm sends that, so the host's server compares what the user has seen.
        const current = published ?? null;

        if (current !== from) {
            setAction((open) => (open === null ? null : { ...open, from: current }));

            throw new Error(
                current === null
                    ? 'No version is published now.'
                    : `The published version is now version ${numberText(current)}.`,
            );
        }

        actionSent.current = true;
        await send(version, reason, { from, signal });

        // An abandoned send's late result moves no focus.
        if (!signal.aborted) {
            acted.current = true;
        }
    };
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

        let refused = false;
        let rejection: unknown;

        try {
            const answer = onLoadMore();

            if (isThenable(answer)) {
                setLoading(true);
                await answer;
            }
        } catch (caught) {
            refused = true;
            rejection = caught;
        } finally {
            // Settled: the list stops loading before anything else.
            setLoading(false);
            setLoadsSettled((count) => count + 1);
        }

        if (refused) {
            setLoadError(rejectionMessage(rejection, LOAD_FAILED));
        }
    };

    const togglePick = (number: number, on: boolean) =>
        setPicked(on ? [...picked, number].slice(-2) : picked.filter((n) => n !== number));

    const compareHint =
        pickedVersions.length === 2
            ? `Version ${numberText(pickedVersions[0].number)} and version ${numberText(pickedVersions[1].number)} ` +
              'picked.'
            : pickedVersions.length === 1
              ? `Version ${numberText(pickedVersions[0].number)} picked. Pick one more to compare.`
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
                        const draft = isDraft(version.number);
                        const canPublish = offers('publish', version.number);
                        const canRollback = offers('rollback', version.number);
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
                                className="grid gap-1 rounded-md border p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                            >
                                <div className="flex flex-wrap items-center gap-2">
                                    {onCompare !== undefined && (
                                        <Checkbox
                                            aria-label={`Compare version ${numberText(version.number)}`}
                                            checked={isPicked}
                                            disabled={!isPicked && picked.length === 2}
                                            onCheckedChange={(on) => togglePick(version.number, on === true)}
                                        />
                                    )}
                                    <span className="font-medium">Version {numberText(version.number)}</span>
                                    {isPublished && <Badge variant="success">Published</Badge>}
                                    {draft && <Badge variant="outline">Draft</Badge>}
                                </div>
                                <p className="text-sm text-muted-foreground">
                                    {/* Isolated, so a name with a direction mark cannot reorder what follows it. */}
                                    Saved by <bdi>{version.author}</bdi>
                                    <When at={version.savedAt} now={nowMs} timeZone={timezone} />
                                    {version.runCount !== undefined && ` · ${runs(version.runCount)}`}
                                </p>
                                {visibleText(version.reason) !== '' && (
                                    <p className="text-sm break-words whitespace-pre-wrap">
                                        <bdi>{version.reason}</bdi>
                                    </p>
                                )}
                                {(onView !== undefined || canPublish || canRollback) && (
                                    <div className="flex flex-wrap gap-2 pt-1">
                                        {onView !== undefined && (
                                            <Button size="sm" variant="outline" onClick={() => onView(version)}>
                                                View<span className="sr-only"> version {numberText(version.number)}</span>
                                            </Button>
                                        )}
                                        {canPublish && (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => startAction('publish', version)}
                                            >
                                                Publish<span className="sr-only"> version {numberText(version.number)}</span>
                                            </Button>
                                        )}
                                        {canRollback && (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => startAction('rollback', version)}
                                            >
                                                Roll back<span className="sr-only"> to version {numberText(version.number)}</span>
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
                                                ? `Published version ${numberText(move.to)}`
                                                : `Rolled back to version ${numberText(move.to)}`}
                                            {move.from !== null && ` (was version ${numberText(move.from)})`}
                                        </span>
                                        <span className="text-muted-foreground">
                                            by <bdi>{move.by}</bdi>
                                            <When at={move.at} now={nowMs} timeZone={timezone} />
                                        </span>
                                        {visibleText(move.reason) !== '' && (
                                            <span className="break-words whitespace-pre-wrap">
                                                <bdi>{move.reason}</bdi>
                                            </span>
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
                            setActionError(null);
                        }
                    }}
                    title={
                        action.kind === 'publish'
                            ? `Publish version ${numberText(action.version.number)}`
                            : `Roll back to version ${numberText(action.version.number)}`
                    }
                    confirmLabel={
                        action.kind === 'publish'
                            ? `Publish version ${numberText(action.version.number)}`
                            : `Roll back to version ${numberText(action.version.number)}`
                    }
                    // What the dialog sends as `from`: the published version as it opened, or as a refusal last said.
                    description={
                        action.from === null
                            ? `Version ${numberText(action.version.number)} becomes the published version.`
                            : `Version ${numberText(action.version.number)} replaces version ` +
                              `${numberText(action.from)} as the published version.`
                    }
                    variant={action.kind === 'rollback' ? 'destructive' : 'default'}
                    minLength={reasonMinLength}
                    maxLength={reasonMaxLength}
                    error={actionError}
                    onConfirm={(reason, { signal }) => confirmAction(action, reason, signal)}
                    onCloseAutoFocus={(event) => {
                        // After a publish or roll back, or once the version no longer allows it, the button
                        // may be gone: focus goes to the version's row.
                        if (acted.current || !offers(action.kind, action.version.number)) {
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
