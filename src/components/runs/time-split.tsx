import { useMemo, useState } from 'react';
import { formatDuration } from '../../lib/runs/format';
import { Isolated } from '../../lib/runs/isolated';
import { nodeName, plainText } from '../../lib/runs/text';
import { toMs } from '../../lib/runs/time';
import { apportion, sliceMs, TIME_SLICE_KINDS } from '../../lib/runs/time-split';
import type { RunMoment, TimeSlice } from '../../lib/runs/types';
import { useNow } from '../../lib/runs/use-now';
import { cn } from '../../lib/utils';

export type TimeSplitProps = {
    /**
     * Where the run's time went, each moment counted once: a person's turn,
     * a wait on another run, commands running, the rest of the work, or
     * parts of the app's own. The view orders them by kind.
     */
    slices: readonly TimeSlice[];
    /** The split's accessible name; `Where the time went` by default. */
    label?: string;
    /**
     * Now, for parts still growing: the app's clock (its server's time, or a
     * fixed moment). Without one the split ticks on the viewer's clock, each
     * second while any part grows, and a growing part shows the time counted
     * so far on a server and until the page has hydrated.
     */
    now?: RunMoment | null;
    /** How many ticks the strip has: 60 by default, and at most 100. */
    ticks?: number;
    className?: string;
};

const DEFAULT_TICKS = 60;

/** The most ticks a strip draws: 100 ticks of 2 px with 1 px gaps fit a 320 px screen. */
const MAX_TICKS = 100;

/** The most parts the legend lists by name; the rest are summed into one row. */
const LISTED = 50;

/** The longest time a part counts: 8.64e15 ms, as far as a Date reaches, so the whole always sums. */
const FURTHEST_MS = 8.64e15;

/*
 | A kind's colour, as the run views colour the status it stands for: a
 | person's turn in amber, a wait in the muted colour, work in the info
 | colour; commands take a chart colour of their own. Each is the colour
 | for a mark drawn on the page, 3:1 or more against it in both themes
 | (`warning-line` and `info-line`, where `warning` and `info` are not).
 | Whole class names, so Tailwind finds them in this file. A Map, as a
 | kind comes from a host's data: one the library does not know (or one
 | named like a key of Object's own) finds nothing.
 */
const KIND_COLOURS: ReadonlyMap<unknown, string> = new Map([
    ['needs-person', 'bg-warning-line'],
    ['waiting-on-run', 'bg-muted-foreground'],
    ['commands', 'bg-chart-4'],
    ['working', 'bg-info-line'],
]);

/**
 * The one colour of every part with no kind, or a kind the library does not
 * know, and of the parts summed into one row: neutral, and no kind's. The
 * legend's order and the pointer tell such parts apart.
 */
const NEUTRAL_COLOUR = 'bg-foreground';

/** A slice as the split draws it, its id kept once. */
type Entry = { slice: TimeSlice; key: string; colour: string; growing: boolean };

type Part = {
    /** What tells it from the other rows: its slice's id, or `more` for the parts summed together. */
    key: string;
    /** Its slice; null for the parts summed together. */
    slice: TimeSlice | null;
    name: string;
    colour: string;
    ms: number;
    /** Its share of the whole, in whole per cent; null when the whole holds no time. */
    share: number | null;
    ticks: number;
};

/**
 * The slices in time-split's order: by kind, then those with no kind in the
 * app's order. A kind the library does not know (a newer server's, or a
 * key of a plain object) is drawn as no kind, as an unknown status is drawn
 * plainly. Ids are meant to be unique: as the run tree keeps the first node
 * of an id, the split keeps the first slice, and leaves out an entry that
 * is not a slice at all.
 */
function prepare(slices: readonly TimeSlice[]): Entry[] {
    const seen = new Set<string>();
    const unique: TimeSlice[] = [];

    for (const slice of slices) {
        if (typeof slice !== 'object' || slice === null || seen.has(String(slice.id))) {
            continue;
        }

        seen.add(String(slice.id));
        unique.push(slice);
    }

    const entry = (slice: TimeSlice): Entry => ({
        slice,
        key: `slice:${String(slice.id)}`,
        colour: KIND_COLOURS.get(slice.kind) ?? NEUTRAL_COLOUR,
        growing: toMs(slice.growingSince) !== null,
    });

    return [
        ...TIME_SLICE_KINDS.flatMap((kind) => unique.filter((slice) => slice.kind === kind)),
        ...unique.filter((slice) => !KIND_COLOURS.has(slice.kind)),
    ].map(entry);
}

/** A part's time, as the split counts it: 0 for a negative or unreadable one, and at most `FURTHEST_MS`. */
function counted(ms: number): number {
    return Number.isFinite(ms) && ms > 0 ? Math.min(ms, FURTHEST_MS) : 0;
}

/**
 * The places of the `count` largest times, the earlier first among equal
 * ones: one pass, each kept in a sorted list no longer than `count`.
 */
function largest(times: readonly number[], count: number): Set<number> {
    const top: number[] = [];

    times.forEach((ms, index) => {
        if (top.length === count && ms <= times[top[count - 1]!]!) {
            return;
        }

        let at = top.length;

        while (at > 0 && times[top[at - 1]!]! < ms) {
            at -= 1;
        }

        top.splice(at, 0, index);

        if (top.length > count) {
            top.pop();
        }
    });

    return new Set(top);
}

function tickCount(ticks: number | undefined): number {
    const count = ticks === undefined || !Number.isFinite(ticks) ? 0 : Math.floor(ticks);

    return count >= 1 ? Math.min(count, MAX_TICKS) : DEFAULT_TICKS;
}

/** A part's share as the legend writes it: `<1%` for one with time under half a per cent, a dash with no whole. */
function shareText(part: Part): string {
    if (part.share === null) {
        return '—';
    }

    return part.share === 0 && part.ms > 0 ? '<1%' : `${part.share}%`;
}

/**
 * Where a run's time went: its whole time, a strip of ticks in proportion,
 * each part's ticks together, and a legend of each part's time and share.
 * The shares are whole per cents by largest remainder over the true
 * shares, and sum to 100% unless the parts too small for one hold half a
 * per cent or more together: a part under 0.5% reads `<1%` and draws no
 * tick, and no larger part is shrunk to give it one. The legend lists the
 * 50 largest parts and sums the rest into one row. A part still growing
 * grows into now each second. A part's name is the host's text, isolated,
 * so a bidirectional control in one does not reorder the words after it,
 * and left out of its title. A name with no text (missing, null, or neither
 * a string nor a number) gives way to the part's id.
 *
 * A server's clock is not the viewer's: without `now`, a growing part
 * shows the time counted so far until the page has hydrated, so the
 * server's HTML and the browser's first draw match. Then it grows on the
 * viewer's clock.
 */
export function TimeSplit({ slices, label = 'Where the time went', now, ticks, className }: TimeSplitProps) {
    const entries = useMemo(() => prepare(slices), [slices]);
    const live = entries.some((entry) => entry.growing);
    const clock = useNow(live, now);
    const [active, setActive] = useState<string | null>(null);
    const strip = tickCount(ticks);

    const parts = useMemo<Part[]>(() => {
        // Only a growing slice's time moves with the clock; the rest are read as they stand.
        const times = entries.map(({ slice, growing }) => counted(growing ? sliceMs(slice, clock) : slice.ms));
        const listed = entries.length > LISTED + 1 ? largest(times, LISTED) : null;
        const shown: Omit<Part, 'share' | 'ticks'>[] = [];
        let rest = 0;
        let restCount = 0;

        entries.forEach(({ slice, key, colour }, index) => {
            if (listed === null || listed.has(index)) {
                shown.push({ key, slice, name: nodeName(slice), colour, ms: times[index]! });
            } else {
                rest += times[index]!;
                restCount += 1;
            }
        });

        if (restCount > 0) {
            shown.push({
                key: 'more',
                slice: null,
                name: `${restCount.toLocaleString('en-US')} more ${restCount === 1 ? 'part' : 'parts'}`,
                colour: NEUTRAL_COLOUR,
                ms: rest,
            });
        }

        const weights = shown.map((part) => part.ms);
        const whole = weights.reduce((sum, ms) => sum + ms, 0);
        const shares = apportion(weights, 100);
        const tickShares = apportion(weights, strip);

        return shown.map((part, index) => ({
            ...part,
            share: whole > 0 ? shares[index]! : null,
            ticks: tickShares[index]!,
        }));
    }, [entries, clock, strip]);

    /*
     | A row that goes while the pointer is on it (the host drops its part,
     | or it falls into the parts summed together) gets no pointerleave. Let
     | go of it here, as the split draws, so nothing stays dimmed and the
     | part does not light again if it comes back.
     */
    const pointedAt = active !== null && parts.some((part) => part.key === active) ? active : null;

    if (pointedAt !== active) {
        setActive(null);
    }

    const total = parts.reduce((sum, part) => sum + part.ms, 0);
    const filled = parts.reduce((sum, part) => sum + part.ticks, 0);
    const listLabel = `${label}, by part`;

    const pointerOn = (key: string) => ({
        onPointerEnter: () => setActive(key),
        onPointerLeave: () => setActive((current) => (current === key ? null : current)),
    });

    return (
        <div
            role="group"
            aria-label={label}
            data-slot="time-split"
            className={cn('flex min-w-0 flex-col gap-3 text-sm', className)}
        >
            <div className="flex items-baseline gap-2">
                <span className="text-muted-foreground">Total</span>
                <span data-part="total" className="font-medium tabular-nums">
                    {formatDuration(total)}
                </span>
                {live ? (
                    <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span aria-hidden="true" className="size-1.5 rounded-full bg-info motion-safe:animate-pulse" />
                        live
                    </span>
                ) : null}
            </div>

            {/*
             | Ticks shrink to fit, down to 2 px with 1 px between them. Empty
             | ticks (no time, or the room the parts too short for a tick
             | hold together) are short marks in the muted colour, 3:1 or
             | more against the page, so they read as empty, not as a wait.
             */}
            <div aria-hidden="true" data-slot="time-split-strip" className="flex h-8 items-stretch gap-px">
                {parts.flatMap((part) =>
                    Array.from({ length: part.ticks }, (_, index) => (
                        <span
                            key={`${part.key}#${index}`}
                            data-part="tick"
                            data-slice={part.slice === null ? undefined : String(part.slice.id)}
                            data-more={part.slice === null ? 'true' : undefined}
                            data-dimmed={pointedAt !== null && pointedAt !== part.key ? 'true' : undefined}
                            className={cn(
                                'min-w-[2px] flex-1 rounded-full transition-opacity',
                                part.colour,
                                pointedAt !== null && pointedAt !== part.key && 'opacity-30',
                            )}
                            {...pointerOn(part.key)}
                        />
                    )),
                )}
                {Array.from({ length: Math.max(strip - filled, 0) }, (_, index) => (
                    <span
                        key={`empty-${index}`}
                        data-part="tick"
                        className="h-1 min-w-[2px] flex-1 self-center rounded-full bg-muted-foreground"
                    />
                ))}
            </div>

            {parts.length === 0 ? (
                <p className="text-muted-foreground">No time yet.</p>
            ) : (
                <ul aria-label={listLabel} className="flex flex-col gap-1.5">
                    {parts.map((part) => (
                        <li
                            key={part.key}
                            data-active={pointedAt === part.key ? 'true' : undefined}
                            data-more={part.slice === null ? 'true' : undefined}
                            className={cn(
                                'flex items-center gap-2 rounded-md px-1.5 py-1 transition-colors',
                                pointedAt === part.key && 'bg-accent',
                            )}
                            {...pointerOn(part.key)}
                        >
                            <span
                                aria-hidden="true"
                                data-part="swatch"
                                className={cn('size-2.5 shrink-0 rounded-sm', part.colour)}
                            />
                            <span
                                data-part="name"
                                title={part.slice === null ? part.name : plainText(part.name)}
                                className="min-w-0 flex-1 truncate"
                            >
                                {part.slice === null ? part.name : <Isolated>{part.name}</Isolated>}
                            </span>
                            {/* On a pointed-at row, the time is in the foreground's colour: the muted one is under 4.5:1 on the accent. */}
                            <span
                                data-part="time"
                                className={cn(
                                    'tabular-nums',
                                    pointedAt === part.key ? 'text-foreground' : 'text-muted-foreground',
                                )}
                            >
                                {formatDuration(part.ms)}
                            </span>
                            <span data-part="share" className="w-10 text-right font-medium tabular-nums">
                                {shareText(part)}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
