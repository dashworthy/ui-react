import { useState } from 'react';

import { withDefaults } from '../../lib/labels';
import { cn } from '../../lib/utils';
import { Button } from '../button';
import { Spinner } from '../spinner';

/** One saved version, as the timeline shows it. */
export interface VersionTimelineItem {
    /** Its number, which `from`, `to` and `onPick` name it by. */
    number: number;
    /** Its heading, such as "Version 4". */
    title: string;
    /** Who saved it and when, such as "Mira Quellbrook · 2 hours ago · Dec 24, 2026, 9:40 AM". */
    byline: string;
    /** Why it was saved. */
    reason: string;
    /** The lines it added and removed against the version before it. */
    changes: { added: number; removed: number };
}

/** Every word the timeline writes, each English unless `labels` gives its own. */
export interface VersionTimelineLabels {
    /** The tag on the version compared from: `From`. */
    from: string;
    /** The tag on the version compared to: `To`. */
    to: string;
    /** What a screen reader hears for +N −N: `3 added, 1 removed`. */
    changes: (added: number, removed: number) => string;
    /** The button that loads older versions: `Load more versions`. */
    loadMore: string;
    /** What shows by that button when the older versions do not load: `The older versions didn't load. Try again.` */
    loadFailed: string;
}

export interface VersionTimelineProps {
    /** Newest first. */
    items: VersionTimelineItem[];
    /** The number of the version compared from: tagged From, its dot ringed. */
    from: number;
    /** The number of the version compared to: tagged To and pressed. */
    to: number;
    /** A version was pressed, by its number. */
    onPick: (number: number) => void;
    /** Words for an app in another language; each one left out stays English. */
    labels?: Partial<VersionTimelineLabels>;
    /** Whether older versions are left to load: Load more shows while it is true and `onLoadMore` is given. */
    hasMore?: boolean;
    /** Loads the next older versions, settling when they are in `items`. A rejection shows `labels.loadFailed`. */
    onLoadMore?: () => Promise<void>;
    className?: string;
}

const LABELS: VersionTimelineLabels = {
    from: 'From',
    to: 'To',
    changes: (added, removed) => `${added} added, ${removed} removed`,
    loadMore: 'Load more versions',
    loadFailed: "The older versions didn't load. Try again.",
};

/** Focuses an element as it is attached: the first row a load brings in, as the button pressed may have gone. */
const focusOnAttach = (element: HTMLButtonElement | null) => {
    element?.focus();
};

/**
 * A record's saved versions, newest first, on a rail of dots: each version's title, its From or To tag, the lines it
 * added and removed, who saved it and when, and why. The versions between From and To are filled on the rail. Pressing
 * a version picks it (`onPick`), as the host's compare takes it, and the version compared to is pressed. Load more asks
 * for older versions while `hasMore`, and focus moves to the first one it brings.
 */
export function VersionTimeline({ items, from, to, onPick, labels, hasMore = false, onLoadMore, className }: VersionTimelineProps) {
    const words = withDefaults(LABELS, labels);
    const [loading, setLoading] = useState(false);
    const [failed, setFailed] = useState(false);
    // The version the last load started after: the row after it takes focus once it is drawn.
    const [loadedAfter, setLoadedAfter] = useState<number>();
    const low = Math.min(from, to);
    const high = Math.max(from, to);
    const firstLoaded = items.findIndex((item) => item.number === loadedAfter) + 1;

    const loadMore = (load: () => Promise<void>) => {
        const last = items.at(-1)?.number;

        setLoading(true);
        setFailed(false);
        load().then(
            () => {
                setLoading(false);
                setLoadedAfter(last);
            },
            () => {
                setLoading(false);
                setFailed(true);
            },
        );
    };

    return (
        <div className={cn('flex flex-col gap-3', className)}>
            <ol className="m-0 list-none p-0">
                {items.map((item, index) => {
                    const between = item.number > low && item.number <= high;
                    const isFrom = item.number === from;
                    const isTo = item.number === to;
                    const last = index === items.length - 1;

                    return (
                        <li key={item.number} className="flex gap-3">
                            <div aria-hidden="true" className="flex w-3 flex-col items-center pt-3.5">
                                <span
                                    data-rail={between ? 'between' : isFrom ? 'from' : 'outside'}
                                    className={cn(
                                        'box-border size-3 rounded-full border-2',
                                        between
                                            ? 'border-primary bg-primary'
                                            : isFrom
                                              ? 'border-primary bg-background'
                                              : 'border-neutral-300 bg-background dark:border-neutral-600',
                                    )}
                                />
                                <span
                                    className={cn(
                                        'mt-1 w-0.5 flex-1',
                                        last ? 'bg-transparent' : between ? 'bg-primary' : 'bg-border',
                                    )}
                                />
                            </div>
                            <button
                                type="button"
                                ref={index === firstLoaded && firstLoaded > 0 ? focusOnAttach : undefined}
                                aria-pressed={isTo}
                                onClick={() => {
                                    onPick(item.number);
                                }}
                                className="mb-1 flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 rounded-lg border-0 bg-transparent px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted"
                            >
                                <span className="flex w-full flex-wrap items-center gap-2">
                                    <span className="font-medium">{item.title}</span>
                                    {isFrom && (
                                        <span className="rounded-md border border-neutral-300 px-1.5 py-px text-xs leading-4 text-neutral-700 dark:border-neutral-600 dark:text-neutral-300">
                                            {words.from}
                                        </span>
                                    )}
                                    {isTo && (
                                        <span className="rounded-md bg-primary px-[7px] py-0.5 text-xs leading-4 text-primary-foreground">
                                            {words.to}
                                        </span>
                                    )}
                                    <span className="ml-auto font-mono text-xs tabular-nums">
                                        <span aria-hidden="true">
                                            <span className="text-[#116329] dark:text-green-400">+{item.changes.added}</span>{' '}
                                            <span className="text-[#b31d28] dark:text-red-400">−{item.changes.removed}</span>
                                        </span>
                                        <span className="sr-only">{words.changes(item.changes.added, item.changes.removed)}</span>
                                    </span>
                                </span>
                                <span className="text-[13px] text-[#666666] dark:text-neutral-400">{item.byline}</span>
                                <span className="break-words">{item.reason}</span>
                            </button>
                        </li>
                    );
                })}
            </ol>
            {hasMore && onLoadMore && (
                <div className="flex flex-wrap items-center gap-3">
                    <Button
                        variant="outline"
                        size="sm"
                        className="h-8 rounded-lg px-3 text-[13px] font-medium"
                        disabled={loading}
                        onClick={() => {
                            loadMore(onLoadMore);
                        }}
                    >
                        {loading && <Spinner />}
                        {words.loadMore}
                    </Button>
                    {failed && (
                        <p role="alert" className="text-sm text-destructive">
                            {words.loadFailed}
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
