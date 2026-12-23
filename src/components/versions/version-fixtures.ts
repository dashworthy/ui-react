import { SAMPLE_LONG_NAME, SAMPLE_PEOPLE } from '../../sample-people';
import type { PointerMove, VersionItem } from './version-history';

/** The "now" the stories count from, so their relative times stay the same. */
export const STORY_NOW = new Date(Date.UTC(2026, 11, 22, 15, 0, 0));

/** A flow's five versions, oldest first, as a host may send them. */
export const FLOW_VERSIONS: VersionItem[] = [
    { number: 1, author: SAMPLE_PEOPLE[0], savedAt: '2026-12-01T09:12:00Z', reason: 'First draft of the review flow', runCount: 12 },
    { number: 2, author: SAMPLE_PEOPLE[1], savedAt: '2026-12-08T16:40:00Z', reason: 'Adds the security review gate', runCount: 30 },
    { number: 3, author: SAMPLE_PEOPLE[0], savedAt: '2026-12-15T11:05:00Z', reason: 'The gate asks who owns the change', runCount: 7 },
    { number: 4, author: SAMPLE_PEOPLE[2], savedAt: '2026-12-21T13:20:00Z', reason: 'Runs the tests before the review', runCount: 0 },
    { number: 5, author: SAMPLE_PEOPLE[1], savedAt: '2026-12-22T14:03:07Z', reason: 'Fixes the prompt for the summary stage', runCount: 0 },
];

/** How the flow's published pointer moved. */
export const FLOW_POINTER_LOG: PointerMove[] = [
    { kind: 'publish', from: null, to: 1, by: SAMPLE_PEOPLE[0], at: '2026-12-01T09:30:00Z', reason: 'Ready for the team' },
    { kind: 'publish', from: 1, to: 2, by: SAMPLE_PEOPLE[1], at: '2026-12-09T08:00:00Z', reason: 'Every change now gets a security review' },
    { kind: 'publish', from: 2, to: 4, by: SAMPLE_PEOPLE[2], at: '2026-12-21T13:45:00Z', reason: 'Tests first' },
    { kind: 'rollback', from: 4, to: 3, by: SAMPLE_PEOPLE[0], at: '2026-12-22T10:15:00Z', reason: 'Version 4 runs the tests twice on a retry' },
];

/** A prompt's versions, which have no published pointer. */
export const PROMPT_VERSIONS: VersionItem[] = [
    { number: 1, author: SAMPLE_PEOPLE[0], savedAt: '2026-11-20T10:00:00Z', reason: 'First version' },
    { number: 2, author: SAMPLE_PEOPLE[0], savedAt: '2026-12-02T15:30:00Z', reason: 'Asks for the risks as a list' },
    { number: 3, author: SAMPLE_PEOPLE[2], savedAt: '2026-12-22T12:45:00Z', reason: 'Names the files the stage may change' },
];

const LONG =
    'Moves the summary stage after the tests, so the summary can say which tests failed and why. ' +
    'It also splits the reviewer prompt in two: one part asks what changed and one asks what could break, ' +
    'because a single question got long answers that mixed the two. See the thread in #flows for the discussion, ' +
    'and https://example.com/a-very-long-link-that-should-wrap-rather-than-push-the-card-wider-than-its-column.';

/** Versions whose reasons run long, with line breaks and a long link. */
export const LONG_REASON_VERSIONS: VersionItem[] = [
    { number: 1, author: SAMPLE_PEOPLE[0], savedAt: '2026-12-10T09:00:00Z', reason: 'First draft', runCount: 3 },
    { number: 2, author: SAMPLE_LONG_NAME, savedAt: '2026-12-20T09:00:00Z', reason: LONG, runCount: 1 },
    { number: 3, author: SAMPLE_PEOPLE[2], savedAt: '2026-12-22T09:00:00Z', reason: 'Line one of the reason.\nLine two, after a break.\n\nA new paragraph.' },
];

/** The newest version `manyVersions` makes, saved a day before the stories' now. */
export const MANY_NEWEST = 50;

/**
 * Versions `from` to `from + count - 1`, newest last. Version n is saved
 * `MANY_NEWEST + 1 - n` days before the stories' now, whichever call makes
 * it, so the older versions a story loads later have earlier times.
 */
export function manyVersions(count: number, from = 1): VersionItem[] {
    return Array.from({ length: count }, (_, index) => {
        const number = from + index;

        return {
            number,
            author: SAMPLE_PEOPLE[number % 3],
            savedAt: new Date(STORY_NOW.getTime() - (MANY_NEWEST + 1 - number) * 86_400_000).toISOString(),
            reason: `Change ${number} to the flow`,
            runCount: number % 4,
        };
    });
}
