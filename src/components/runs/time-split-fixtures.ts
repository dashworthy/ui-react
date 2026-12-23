import type { TimeSlice } from '../../lib/runs/types';

/*
 | Splits for the time split's stories and tests: where the release-notes
 | run's time went (see run-fixtures.ts), counted once however many branches
 | overlapped. A live split's growing part runs back from `now`.
 */

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** The release-notes run, signed off and published: 18m 15s in all. */
export function finishedSplit(): TimeSlice[] {
    return [
        { id: 'needs-person', name: 'Needs you', kind: 'needs-person', ms: 4 * MINUTE + 10 * SECOND },
        { id: 'waiting-on-run', name: 'Waiting on run 80', kind: 'waiting-on-run', ms: MINUTE + 20 * SECOND },
        { id: 'commands', name: 'Running commands', kind: 'commands', ms: 3 * MINUTE + 5 * SECOND },
        { id: 'working', name: 'Working', kind: 'working', ms: 9 * MINUTE + 40 * SECOND },
    ];
}

/**
 * The run 13 minutes in, its sign-off gate waiting on a person since two
 * minutes ago: that part grows into now.
 */
export function liveSplit(now: number): TimeSlice[] {
    return [
        {
            id: 'needs-person',
            name: 'Needs you',
            kind: 'needs-person',
            ms: 50 * SECOND,
            growingSince: new Date(now - 2 * MINUTE).toISOString(),
        },
        { id: 'commands', name: 'Running commands', kind: 'commands', ms: 2 * MINUTE + 35 * SECOND },
        { id: 'working', name: 'Working', kind: 'working', ms: 7 * MINUTE + 35 * SECOND },
    ];
}

/** A run that spent most of its day waiting for someone to answer its gate. */
export function needsPersonHeavySplit(): TimeSlice[] {
    return [
        { id: 'needs-person', name: 'Needs you', kind: 'needs-person', ms: 2 * HOUR + 14 * MINUTE },
        { id: 'commands', name: 'Running commands', kind: 'commands', ms: 2 * MINUTE + 5 * SECOND },
        { id: 'working', name: 'Working', kind: 'working', ms: 6 * MINUTE + 40 * SECOND },
    ];
}

/** A run with no gates, dependencies or commands: all of it was work. */
export function singleKindSplit(): TimeSlice[] {
    return [{ id: 'working', name: 'Working', kind: 'working', ms: 7 * MINUTE + 12 * SECOND }];
}

/** A run that started and ended in the same moment: its parts hold no time. */
export function zeroTimeSplit(): TimeSlice[] {
    return [
        { id: 'needs-person', name: 'Needs you', kind: 'needs-person', ms: 0 },
        { id: 'working', name: 'Working', kind: 'working', ms: 0 },
    ];
}

/**
 * The app's own parts, with no kind: the release-notes run's time by stage
 * visit, the loop-back's second edit and verify among them, and a publish
 * step too short to show a whole per cent, which reads `<1%`.
 */
export function manySlicesSplit(): TimeSlice[] {
    return [
        { id: 'collect/1', name: 'Collect', ms: MINUTE + 5 * SECOND },
        { id: 'draft/1', name: 'Draft', ms: 4 * MINUTE + 20 * SECOND },
        { id: 'edit/1', name: 'Edit', ms: 2 * MINUTE + 10 * SECOND },
        { id: 'verify/1', name: 'Verify', ms: MINUTE + 24 * SECOND },
        { id: 'edit/2', name: 'Edit (visit 2)', ms: MINUTE + 50 * SECOND },
        { id: 'verify/2', name: 'Verify (visit 2)', ms: MINUTE + 2 * SECOND },
        { id: 'sign-off/1', name: 'Sign-off', ms: 6 * MINUTE + 3 * SECOND },
        { id: 'publish/1', name: 'Publish', ms: 2 * SECOND },
    ];
}

/**
 * A long run's time by stage visit: a two-hour sign-off gate, 90% of it,
 * and 140 visits of 3 to 8 seconds, each under half a per cent. The legend
 * lists the 50 largest parts and sums the other 91 visits into one row, 5%.
 */
export function manyPartsSplit(): TimeSlice[] {
    return [
        { id: 'sign-off/1', name: 'Sign-off', kind: 'needs-person', ms: 120 * MINUTE },
        ...Array.from({ length: 140 }, (_, index) => ({
            id: `stage/${index + 1}`,
            name: `Stage visit ${index + 1}`,
            ms: (3 + ((index * 7) % 6)) * SECOND,
        })),
    ];
}
