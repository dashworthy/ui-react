import { toMs } from './time';
import type { TimeSlice, TimeSliceKind } from './types';

/**
 * What time-split counts a moment of a run as, first taking it: where
 * branches overlap, a moment a person's turn falls in counts as theirs, then
 * a wait on another run, then commands running, then the rest of the work.
 */
export const TIME_SLICE_KINDS: readonly TimeSliceKind[] = ['needs-person', 'waiting-on-run', 'commands', 'working'];

/**
 * A slice's time as of `now`: its `ms`, grown by the time since the moment it
 * has been growing since. It never shrinks, as a viewer's clock may lag the
 * server's, and a moment that cannot be read grows it by nothing. With no
 * now (null on a server and while hydrating, see `useNow`), it grows by
 * nothing either: its time is the `ms` counted so far.
 */
export function sliceMs(slice: TimeSlice, now: number | null): number {
    const since = toMs(slice.growingSince);

    return since === null || now === null ? slice.ms : slice.ms + Math.max(now - since, 0);
}

/**
 * Splits `whole` units (a hundred per cent, a strip's ticks) among parts in
 * proportion to their weights, so the parts always sum to the whole: each
 * part takes the whole units of its exact share, and the units rounding
 * leaves over go to the largest fractions, the earlier part first on a tie
 * (largest remainder). A part with any weight then gets at least one unit,
 * taken from the largest part, so no time spent reads as none, when there
 * are units enough for every such part. A negative or unreadable weight
 * counts as none; with no weight at all, or no units, every part gets none.
 */
export function apportion(weights: readonly number[], whole: number): number[] {
    const counted = weights.map((weight) => (Number.isFinite(weight) && weight > 0 ? weight : 0));
    const total = counted.reduce((sum, weight) => sum + weight, 0);
    const units = Number.isFinite(whole) ? Math.max(Math.floor(whole), 0) : 0;

    if (total === 0 || units === 0) {
        return counted.map(() => 0);
    }

    const exact = counted.map((weight) => (weight / total) * units);
    const parts = exact.map(Math.floor);
    let left = units - parts.reduce((sum, part) => sum + part, 0);

    const byFraction = exact
        .map((share, index) => ({ index, fraction: share - Math.floor(share) }))
        .sort((a, b) => b.fraction - a.fraction || a.index - b.index);

    for (const { index } of byFraction) {
        if (left === 0) {
            break;
        }

        parts[index] += 1;
        left -= 1;
    }

    const weighted = counted.filter((weight) => weight > 0).length;

    if (weighted <= units) {
        counted.forEach((weight, index) => {
            if (weight > 0 && parts[index] === 0) {
                const largest = parts.indexOf(Math.max(...parts));

                parts[largest] -= 1;
                parts[index] = 1;
            }
        });
    }

    return parts;
}
