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
 * proportion to their weights, by largest remainder over their true shares:
 * each part takes the whole units of its exact share, and the units
 * rounding leaves over go to the largest fractions, the earlier part first
 * on a tie. There is no minimum: a part under half a unit takes none (a
 * view writes it `<1%` and draws it no tick), and nothing is taken from a
 * larger part to give it one. So a larger part never takes fewer units than
 * a smaller one.
 *
 * The units handed out are the rounded share of the parts that take any:
 * the whole, unless the parts under half a unit hold half a unit or more
 * together, which no other part is inflated to cover.
 *
 * The weights are scaled by the largest first, so weights too large to sum
 * still split. A negative or unreadable weight counts as none; with no
 * weight at all, or no units, every part gets none.
 */
export function apportion(weights: readonly number[], whole: number): number[] {
    const units = Number.isFinite(whole) ? Math.max(Math.floor(whole), 0) : 0;
    const counted = weights.map((weight) => (Number.isFinite(weight) && weight > 0 ? weight : 0));
    let largest = 0;

    // A loop, not a spread into Math.max, which overflows the stack on a run of very many parts.
    for (const weight of counted) {
        if (weight > largest) {
            largest = weight;
        }
    }

    if (largest === 0 || units === 0) {
        return counted.map(() => 0);
    }

    let total = 0;

    for (const weight of counted) {
        total += weight / largest;
    }

    const exact = counted.map((weight) => (weight / largest / total) * units);
    const parts = exact.map(Math.floor);
    const taking: number[] = [];
    let held = 0;
    let given = 0;

    exact.forEach((share, index) => {
        if (share >= 0.5) {
            taking.push(index);
            held += share;
            given += parts[index]!;
        }
    });

    const fraction = (index: number) => exact[index]! - parts[index]!;
    let left = Math.min(Math.round(held), units) - given;

    taking.sort((a, b) => fraction(b) - fraction(a) || a - b);

    for (const index of taking) {
        if (left <= 0) {
            break;
        }

        parts[index] += 1;
        left -= 1;
    }

    return parts;
}
