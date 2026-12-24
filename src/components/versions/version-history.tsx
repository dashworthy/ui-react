import { Loader2Icon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useUiAdapter } from '../../adapter';
import { formatDateCell, momentMs } from '../../lib/grid/cell-format';
import { withDefaults } from '../../lib/labels';
import { rejectionMessage } from '../../lib/rejection-message';
import { cn } from '../../lib/utils';
import { relativeTime, useMinuteClock } from '../../lib/versions/relative-time';
import { visibleText } from '../../lib/visible-text';
import { Badge } from '../badge';
import { Button } from '../button';
import { Checkbox } from '../checkbox';
import { ReasonDialog } from '../reason-dialog';
import type { ReasonDialogLabels } from '../reason-dialog';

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
    /** The words the history writes itself, its dialog's included; each one left out is the English. */
    labels?: Partial<VersionHistoryLabels>;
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

/**
 * The words `VersionHistory` writes itself. A word that takes a number or a
 * name is a function of it. Version numbers come as numbers. Names (authors
 * and movers) come already isolated, so a name cannot reorder the words around
 * it: nodes to place in what the function returns, such as `<>par {by}</>`,
 * not to write into a string. A button's text and its name are two words; the
 * name contains the text, for those who say what they see to press it. The
 * list's heading is the `heading` prop.
 */
export type VersionHistoryLabels = {
    /** The list with no versions: `No versions yet.` */
    noVersions: string;
    /** A version's title: `Version 3`. */
    version: (number: number) => string;
    /** The published version's badge: `Published`. */
    published: string;
    /** A draft's badge: `Draft`. */
    draft: string;
    /** Who saved a version: `Saved by Ann`. */
    savedBy: (author: ReactNode) => ReactNode;
    /** How many runs used a version: `No runs`, `1 run`, `4 runs`. */
    runs: (count: number) => string;
    /** How long ago a moment was, from epoch milliseconds: `56 minutes ago`, `just now`. */
    relativeTime: (thenMs: number, nowMs: number) => string;
    /** A moment's date and time in the adapter's timezone: `Dec 22, 2026, 9:03 AM`. */
    dateTime: (ms: number, timeZone: string) => string;
    /** The button that compares two picked versions: `Compare`. */
    compare: string;
    /** A version's compare checkbox, for a screen reader: `Compare version 3`. */
    compareVersion: (number: number) => string;
    /** The compare hint with nothing picked: `Pick two versions to compare.` */
    pickTwo: string;
    /** The compare hint with one version picked: `Version 3 picked. Pick one more to compare.` */
    pickedOne: (number: number) => string;
    /** The compare hint with two versions picked, the older first: `Version 1 and version 3 picked.` */
    pickedTwo: (older: number, newer: number) => string;
    /** The view button's text: `View`. */
    view: string;
    /** The view button's name, which contains its text: `View version 3`. */
    viewVersion: (number: number) => string;
    /** The publish button's text: `Publish`. */
    publish: string;
    /** The publish button's name, which contains its text, and its dialog's title and confirm: `Publish version 3`. */
    publishVersion: (number: number) => string;
    /** The roll back button's text: `Roll back`. */
    rollBack: string;
    /** The roll back button's name, which contains its text, and its dialog's title and confirm: `Roll back to version 1`. */
    rollBackTo: (number: number) => string;
    /** The dialog's description with none published: `Version 3 becomes the published version.` */
    becomesPublished: (number: number) => string;
    /** The dialog's description: `Version 3 replaces version 2 as the published version.` */
    replacesPublished: (number: number, from: number) => string;
    /** A publish Confirm refuses as the host took `onPublish` away: `Version 3 can no longer be published here.` */
    cannotPublish: (number: number) => string;
    /** A roll back Confirm refuses as the host took `onRollback` away: `Version 1 can no longer be rolled back to here.` */
    cannotRollBack: (number: number) => string;
    /** A publish Confirm refuses: `Version 3 is no longer newer than the published version.` */
    notNewer: (number: number) => string;
    /** A roll back Confirm refuses: `Version 1 is no longer older than the published version.` */
    notOlder: (number: number) => string;
    /** Confirm refuses once as the pointer was taken away: `No version is published now.` */
    noneNowPublished: string;
    /** Confirm refuses once as the pointer moved: `The published version is now version 1.` */
    nowPublished: (number: number) => string;
    /** The dialog's cancel button: `Cancel`. */
    cancel: string;
    /** The dialog's reason field: `Reason`. */
    reason: string;
    /** The rest of the dialog's words, as `ReasonDialog`'s `labels`. */
    reasonDialog: Partial<ReasonDialogLabels>;
    /** The button that loads older versions: `Load more versions`. */
    loadMore: string;
    /** A refused load with no words of its own: `Couldn't load more versions. Try again.` */
    loadFailed: string;
    /** The publishing history's heading: `Publishing history`. */
    publishingHistory: string;
    /** The publishing history with no moves: `No version has been published.` */
    nonePublished: string;
    /** A publish in the history, `from` null for the first: `Published version 3 (was version 1)`. */
    publishedMove: (to: number, from: number | null) => string;
    /** A roll back in the history: `Rolled back to version 2 (was version 3)`. */
    rolledBackMove: (to: number, from: number | null) => string;
    /** Who moved the pointer: `by Bo`. */
    movedBy: (by: ReactNode) => ReactNode;
};

/** ` (was version 1)` after a move, or nothing for the first publish. */
const was = (from: number | null) => (from === null ? '' : ` (was version ${from})`);

const LABELS: VersionHistoryLabels = {
    noVersions: 'No versions yet.',
    version: (number) => `Version ${number}`,
    published: 'Published',
    draft: 'Draft',
    savedBy: (author) => <>Saved by {author}</>,
    runs,
    relativeTime,
    dateTime: (ms, timeZone) => formatDateCell(new Date(ms).toISOString(), 'datetime', { timeZone }),
    compare: 'Compare',
    compareVersion: (number) => `Compare version ${number}`,
    pickTwo: 'Pick two versions to compare.',
    pickedOne: (number) => `Version ${number} picked. Pick one more to compare.`,
    pickedTwo: (older, newer) => `Version ${older} and version ${newer} picked.`,
    view: 'View',
    viewVersion: (number) => `View version ${number}`,
    publish: 'Publish',
    publishVersion: (number) => `Publish version ${number}`,
    rollBack: 'Roll back',
    rollBackTo: (number) => `Roll back to version ${number}`,
    becomesPublished: (number) => `Version ${number} becomes the published version.`,
    replacesPublished: (number, from) => `Version ${number} replaces version ${from} as the published version.`,
    cannotPublish: (number) => `Version ${number} can no longer be published here.`,
    cannotRollBack: (number) => `Version ${number} can no longer be rolled back to here.`,
    notNewer: (number) => `Version ${number} is no longer newer than the published version.`,
    notOlder: (number) => `Version ${number} is no longer older than the published version.`,
    noneNowPublished: 'No version is published now.',
    nowPublished: (number) => `The published version is now version ${number}.`,
    cancel: 'Cancel',
    reason: 'Reason',
    reasonDialog: {},
    loadMore: 'Load more versions',
    loadFailed: "Couldn't load more versions. Try again.",
    publishingHistory: 'Publishing history',
    nonePublished: 'No version has been published.',
    publishedMove: (to, from) => `Published version ${to}${was(from)}`,
    rolledBackMove: (to, from) => `Rolled back to version ${to}${was(from)}`,
    movedBy: (by) => <>by {by}</>,
};

/** A publish or roll back whose dialog is open, with the published version as it opened. */
type Action = { kind: 'publish' | 'rollback'; version: VersionItem; from: number | null };

/** Whether `value` can be awaited as a promise: a promise from any realm, or any thenable. */
const isThenable = (value: unknown): value is PromiseLike<unknown> =>
    typeof (value as { then?: unknown } | null | undefined)?.then === 'function';

/**
 * A version number or a run count as the labels get it: always a number, so a host's unchecked string
 * cannot carry a direction mark or other words into a label or a sentence.
 */
const asNumber = (number: number): number => Number(number);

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
function When({ at, now, timeZone, labels }: { at: VersionMoment; now: number | null; timeZone: string; labels: VersionHistoryLabels }) {
    const ms = momentMs(at);

    if (ms === null) {
        return null;
    }

    return (
        <>
            {now !== null && ` · ${labels.relativeTime(ms, now)}`}
            {' · '}
            <time dateTime={new Date(ms).toISOString()}>{labels.dateTime(ms, timeZone)}</time>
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
    labels,
    now,
    className,
}: VersionHistoryProps) {
    const words = withDefaults(LABELS, labels);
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
            throw new Error(kind === 'publish' ? words.cannotPublish(asNumber(version.number)) : words.cannotRollBack(asNumber(version.number)));
        }

        if (kind === 'publish' ? !isDraft(version.number) : !isOlder(version.number)) {
            throw new Error(kind === 'publish' ? words.notNewer(asNumber(version.number)) : words.notOlder(asNumber(version.number)));
        }

        // The pointer moved, but the action still makes sense: the dialog now says what it replaces,
        // and the next Confirm sends that, so the host's server compares what the user has seen.
        const current = published ?? null;

        if (current !== from) {
            setAction((open) => (open === null ? null : { ...open, from: current }));

            throw new Error(current === null ? words.noneNowPublished : words.nowPublished(asNumber(current)));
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
            setLoadError(rejectionMessage(rejection, words.loadFailed));
        }
    };

    const togglePick = (number: number, on: boolean) =>
        setPicked(on ? [...picked, number].slice(-2) : picked.filter((n) => n !== number));

    const compareHint =
        pickedVersions.length === 2
            ? words.pickedTwo(asNumber(pickedVersions[0].number), asNumber(pickedVersions[1].number))
            : pickedVersions.length === 1
              ? words.pickedOne(asNumber(pickedVersions[0].number))
              : words.pickTwo;

    const listName = `${id}-heading`;
    const logName = `${id}-log`;
    /** An action's name: its button's, its dialog's title and its confirm's. */
    const actionName = ({ kind, version }: Action) =>
        kind === 'publish' ? words.publishVersion(asNumber(version.number)) : words.rollBackTo(asNumber(version.number));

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
                            {words.compare}
                        </Button>
                    </div>
                )}
            </div>

            {sorted.length === 0 ? (
                <p className="text-sm text-muted-foreground">{words.noVersions}</p>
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
                                            aria-label={words.compareVersion(asNumber(version.number))}
                                            checked={isPicked}
                                            disabled={!isPicked && picked.length === 2}
                                            onCheckedChange={(on) => togglePick(version.number, on === true)}
                                        />
                                    )}
                                    <span className="font-medium">{words.version(asNumber(version.number))}</span>
                                    {isPublished && <Badge variant="success">{words.published}</Badge>}
                                    {draft && <Badge variant="outline">{words.draft}</Badge>}
                                </div>
                                <p className="text-sm text-muted-foreground">
                                    {/* Isolated, so a name with a direction mark cannot reorder what follows it. */}
                                    {words.savedBy(<bdi>{version.author}</bdi>)}
                                    <When at={version.savedAt} now={nowMs} timeZone={timezone} labels={words} />
                                    {version.runCount !== undefined && ` · ${words.runs(asNumber(version.runCount))}`}
                                </p>
                                {visibleText(version.reason) !== '' && (
                                    <p className="text-sm break-words whitespace-pre-wrap">
                                        <bdi>{version.reason}</bdi>
                                    </p>
                                )}
                                {(onView !== undefined || canPublish || canRollback) && (
                                    <div className="flex flex-wrap gap-2 pt-1">
                                        {onView !== undefined && (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                aria-label={words.viewVersion(asNumber(version.number))}
                                                onClick={() => onView(version)}
                                            >
                                                {words.view}
                                            </Button>
                                        )}
                                        {canPublish && (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                aria-label={words.publishVersion(asNumber(version.number))}
                                                onClick={() => startAction('publish', version)}
                                            >
                                                {words.publish}
                                            </Button>
                                        )}
                                        {canRollback && (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                aria-label={words.rollBackTo(asNumber(version.number))}
                                                onClick={() => startAction('rollback', version)}
                                            >
                                                {words.rollBack}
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
                        {words.loadMore}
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
                        {words.publishingHistory}
                    </Heading>
                    {pointerLog.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{words.nonePublished}</p>
                    ) : (
                        <ol className="grid gap-2">
                            {pointerLog
                                .map((move, index) => ({ move, index, ms: momentMs(move.at) ?? -Infinity }))
                                // Newest first; at the same moment (or none), the one given later first.
                                .sort((a, b) => b.ms - a.ms || b.index - a.index)
                                .map(({ move, index }) => (
                                    <li key={index} className="grid gap-1 text-sm">
                                        <span className="font-medium">
                                            {(move.kind === 'publish' ? words.publishedMove : words.rolledBackMove)(
                                                asNumber(move.to),
                                                move.from === null ? null : asNumber(move.from),
                                            )}
                                        </span>
                                        <span className="text-muted-foreground">
                                            {words.movedBy(<bdi>{move.by}</bdi>)}
                                            <When at={move.at} now={nowMs} timeZone={timezone} labels={words} />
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
                    title={actionName(action)}
                    confirmLabel={actionName(action)}
                    // What the dialog sends as `from`: the published version as it opened, or as a refusal last said.
                    description={
                        action.from === null
                            ? words.becomesPublished(asNumber(action.version.number))
                            : words.replacesPublished(asNumber(action.version.number), asNumber(action.from))
                    }
                    cancelLabel={words.cancel}
                    reasonLabel={words.reason}
                    labels={words.reasonDialog}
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
