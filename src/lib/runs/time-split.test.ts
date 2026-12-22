import { describe, expect, it } from 'vitest';
import { TIME_SLICE_KINDS } from './time-split';

describe('TIME_SLICE_KINDS', () => {
    /*
     | Where branches overlap, a moment of the run counts once, in the first
     | of these it is in: a person's turn before a wait on another run, before
     | commands running, before the rest of the work.
     */
    it('ranks what a moment of a run was spent on, the first taking it', () => {
        expect(TIME_SLICE_KINDS).toEqual(['needs-person', 'waiting-on-run', 'commands', 'working']);
    });
});
