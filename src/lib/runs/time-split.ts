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
 * server's, and a moment that cannot be read grows it by nothing.
 */
export function sliceMs(slice: TimeSlice, now: number): number {
    const since = toMs(slice.growingSince);

    return since === null ? slice.ms : slice.ms + Math.max(now - since, 0);
}
