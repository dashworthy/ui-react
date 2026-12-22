import type { TimeSliceKind } from './types';

/**
 * What time-split counts a moment of a run as, first taking it: where
 * branches overlap, a moment a person's turn falls in counts as theirs, then
 * a wait on another run, then commands running, then the rest of the work.
 */
export const TIME_SLICE_KINDS: readonly TimeSliceKind[] = ['needs-person', 'waiting-on-run', 'commands', 'working'];
