import { useMemo, useState } from 'react';
import { formatDuration } from '../../lib/runs/format';
import { Isolated } from '../../lib/runs/isolated';
import { plainText } from '../../lib/runs/text';
import { toMs } from '../../lib/runs/time';
import { apportion, sliceMs, TIME_SLICE_KINDS } from '../../lib/runs/time-split';
import type { RunMoment, TimeSlice, TimeSliceKind } from '../../lib/runs/types';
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
    /** How many ticks the strip has; 60 by default. */
    ticks?: number;
    className?: string;
};

const DEFAULT_TICKS = 60;

/**
 * A kind's colour, as the run views colour the status it stands for: a
 * person's turn as `needs-person`, a wait as `waiting`, work as `running`;
 * commands take a chart colour of their own. Whole class names, so Tailwind
 * finds them in this file.
 */
const KIND_COLOURS: Record<TimeSliceKind, string> = {
    'needs-person': 'bg-warning',
    'waiting-on-run': 'bg-muted-foreground',
    commands: 'bg-chart-4',
    working: 'bg-info',
};

/** The colours of parts with no kind, in order: the chart colours, then the same, lighter. */
const CHART_COLOURS = [
    'bg-chart-1',
    'bg-chart-2',
    'bg-chart-3',
    'bg-chart-4',
    'bg-chart-5',
    'bg-chart-1/60',
    'bg-chart-2/60',
    'bg-chart-3/60',
    'bg-chart-4/60',
    'bg-chart-5/60',
];

type Part = {
    slice: TimeSlice;
    colour: string;
    ms: number;
    /** Its share of the whole, in per cent; null when the whole holds no time. */
    share: number | null;
    ticks: number;
};

/**
 * The parts in time-split's order: by kind, then those with no kind in the
 * app's order. A kind the library does not know (a newer server's, or a
 * key of a plain object) is drawn as no kind, in the chart colours, as an
 * unknown status is drawn plainly.
 */
function ordered(slices: readonly TimeSlice[]): { slice: TimeSlice; colour: string }[] {
    const kinded = TIME_SLICE_KINDS.flatMap((kind) => slices.filter((slice) => slice.kind === kind));
    const unkinded = slices.filter((slice) => slice.kind === undefined || !TIME_SLICE_KINDS.includes(slice.kind));

    return [
        ...kinded.map((slice) => ({ slice, colour: KIND_COLOURS[slice.kind!] })),
        ...unkinded.map((slice, index) => ({ slice, colour: CHART_COLOURS[index % CHART_COLOURS.length]! })),
    ];
}

function tickCount(ticks: number | undefined): number {
    const count = ticks === undefined || !Number.isFinite(ticks) ? 0 : Math.floor(ticks);

    return count >= 1 ? count : DEFAULT_TICKS;
}

/**
 * Where a run's time went: its whole time, a strip of ticks in proportion,
 * each part's ticks together, and a legend of each part's time and share,
 * the shares summing to exactly 100%. A part still growing grows into now
 * each second. A part's name is the host's text, isolated, so a
 * bidirectional control in one does not reorder the words after it, and
 * left out of its title.
 *
 * A server's clock is not the viewer's: without `now`, a growing part
 * shows the time counted so far until the page has hydrated, so the
 * server's HTML and the browser's first draw match. Then it grows on the
 * viewer's clock.
 */
export function TimeSplit({ slices, label = 'Where the time went', now, ticks, className }: TimeSplitProps) {
    const live = slices.some((slice) => toMs(slice.growingSince) !== null);
    const clock = useNow(live, now);
    const [active, setActive] = useState<string | null>(null);
    const strip = tickCount(ticks);

    const parts = useMemo<Part[]>(() => {
        const inOrder = ordered(slices);
        const times = inOrder.map(({ slice }) => {
            const ms = sliceMs(slice, clock);

            return Number.isFinite(ms) && ms > 0 ? ms : 0;
        });
        const whole = times.reduce((sum, ms) => sum + ms, 0);
        const shares = apportion(times, 100);
        const tickShares = apportion(times, strip);

        return inOrder.map(({ slice, colour }, index) => ({
            slice,
            colour,
            ms: times[index]!,
            share: whole > 0 ? shares[index]! : null,
            ticks: tickShares[index]!,
        }));
    }, [slices, clock, strip]);

    const total = parts.reduce((sum, part) => sum + part.ms, 0);
    const filled = parts.reduce((sum, part) => sum + part.ticks, 0);
    const listLabel = `${label}, by part`;

    const pointerOn = (id: string) => ({
        onPointerEnter: () => setActive(id),
        onPointerLeave: () => setActive((current) => (current === id ? null : current)),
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

            <div aria-hidden="true" data-slot="time-split-strip" className="flex h-8 items-stretch gap-[2px]">
                {parts.flatMap((part) =>
                    Array.from({ length: part.ticks }, (_, index) => (
                        <span
                            key={`${part.slice.id}-${index}`}
                            data-part="tick"
                            data-slice={part.slice.id}
                            data-dimmed={active !== null && active !== part.slice.id ? 'true' : undefined}
                            className={cn(
                                'min-w-px flex-1 rounded-full transition-opacity',
                                part.colour,
                                active !== null && active !== part.slice.id && 'opacity-30',
                            )}
                            {...pointerOn(part.slice.id)}
                        />
                    )),
                )}
                {Array.from({ length: strip - filled }, (_, index) => (
                    <span
                        key={`empty-${index}`}
                        data-part="tick"
                        className="min-w-px flex-1 rounded-full bg-muted-foreground/15"
                    />
                ))}
            </div>

            {parts.length === 0 ? (
                <p className="text-muted-foreground">No time yet.</p>
            ) : (
                <ul aria-label={listLabel} className="flex flex-col gap-1.5">
                    {parts.map((part) => (
                        <li
                            key={part.slice.id}
                            data-active={active === part.slice.id ? 'true' : undefined}
                            className={cn(
                                'flex items-center gap-2 rounded-md px-1.5 py-1 transition-colors',
                                active === part.slice.id && 'bg-accent',
                            )}
                            {...pointerOn(part.slice.id)}
                        >
                            <span
                                aria-hidden="true"
                                data-part="swatch"
                                className={cn('size-2.5 shrink-0 rounded-sm', part.colour)}
                            />
                            <span
                                data-part="name"
                                title={plainText(part.slice.name)}
                                className="min-w-0 flex-1 truncate"
                            >
                                <Isolated>{part.slice.name}</Isolated>
                            </span>
                            <span data-part="time" className="tabular-nums text-muted-foreground">
                                {formatDuration(part.ms)}
                            </span>
                            <span data-part="share" className="w-10 text-right font-medium tabular-nums">
                                {part.share === null ? '—' : `${part.share}%`}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
