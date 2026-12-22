import { describe, expect, it } from 'vitest';
import { sliceMs, TIME_SLICE_KINDS } from './time-split';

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

describe('sliceMs', () => {
    const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);

    it('counts a slice that is not growing as it stands', () => {
        expect(sliceMs({ id: 'a', name: 'Working', ms: 5_000 }, T0)).toBe(5_000);
    });

    /*
     | A slice still growing says since when; the view grows it into now as
     | its clock ticks, with no new data from the app.
     */
    it('grows a slice from the moment it has been growing since up to now', () => {
        const slice = { id: 'a', name: 'Needs you', ms: 5_000, growingSince: new Date(T0).toISOString() };

        expect(sliceMs(slice, T0 + 3_000)).toBe(8_000);
    });

    it('does not shrink a slice when the viewer’s clock lags, or grow one from a moment it cannot read', () => {
        expect(sliceMs({ id: 'a', name: 'Working', ms: 5_000, growingSince: T0 }, T0 - 1_000)).toBe(5_000);
        expect(sliceMs({ id: 'a', name: 'Working', ms: 5_000, growingSince: 'soon' }, T0)).toBe(5_000);
    });
});
