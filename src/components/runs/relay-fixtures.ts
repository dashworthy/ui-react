import type { RunHandoff, RunPart, RunRelay } from '../../lib/runs/types';

/*
 | Relays for ./handoff's stories and tests, built back from `now` so their
 | times read as a run under way. The names are generic: the release-notes
 | run of run-fixtures.ts, stage visit by stage visit, and the handoffs
 | between them.
 */

const SECOND = 1_000;

/** A moment `seconds` after `start`, as an ISO string, the form an app's JSON sends. */
const after = (start: number, seconds: number) => new Date(start + seconds * SECOND).toISOString();

/** The simplest relay: one step hands its work to the next. */
export function twoStepRelay(now: number): RunRelay {
    const start = now - 200 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        id: 'run-two',
        steps: [
            { id: 'collect', name: 'Collect', caption: 'stage', status: 'done', start: at(0), end: at(72) },
            { id: 'draft', name: 'Draft', caption: 'stage', status: 'done', start: at(72), end: at(190) },
        ],
        handoffs: [
            {
                id: 'collect-draft',
                from: 'collect',
                to: 'draft',
                text: '23 changes, grouped by area',
                at: at(72),
                items: [
                    { label: 'changes.json', kind: 'file' },
                    { label: '23 merged changes', kind: 'fact' },
                ],
            },
        ],
    };
}

/**
 * The release-notes run 13 minutes in, as a relay of its stage visits:
 * collected, drafted, edited, verified (the links check failed and lost a
 * file it was meant to pass on), edited and verified again, and now waiting
 * at sign-off for a person.
 */
export function releaseRelay(now: number): RunRelay {
    const start = now - 780 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        id: 'run-release',
        steps: [
            { id: 'collect', name: 'Collect', caption: 'stage', status: 'done', start: at(0), end: at(72), activity: 'Listed 23 merged changes' },
            { id: 'draft', name: 'Draft', caption: 'group', status: 'done', start: at(72), end: at(410) },
            { id: 'edit-1', name: 'Edit', caption: 'stage', status: 'done', start: at(410), end: at(520) },
            { id: 'verify-1', name: 'Verify', caption: 'parallel', status: 'failed', start: at(520), end: at(604), reason: 'Three links answered 404.' },
            { id: 'edit-2', name: 'Edit', caption: 'stage', status: 'done', visit: 2, start: at(604), end: at(690) },
            { id: 'verify-2', name: 'Verify', caption: 'parallel', status: 'done', visit: 2, start: at(690), end: at(760) },
            {
                id: 'sign-off',
                name: 'Sign-off',
                caption: 'gate',
                status: 'needs-person',
                start: at(760),
                activity: 'Waiting for an approval',
                reason: 'Publish the release notes for 4.2 to the changelog?',
            },
        ],
        handoffs: [
            {
                id: 'h-collect',
                from: 'collect',
                to: 'draft',
                text: '23 changes, grouped by area',
                at: at(72),
                items: [
                    { label: 'changes.json', kind: 'file' },
                    { label: 'code.example.com/acme/app/pulls?q=milestone:4.2', kind: 'source' },
                    { label: '23 merged changes', kind: 'fact' },
                    { label: '4 areas: API, billing, exports, UI', kind: 'fact' },
                ],
            },
            {
                id: 'h-draft',
                from: 'draft',
                to: 'edit-1',
                text: 'A first draft, six sections',
                at: at(410),
                items: [
                    { label: 'release-notes.md', kind: 'file' },
                    { label: 'Lead with the export fix', kind: 'decision' },
                ],
            },
            {
                id: 'h-edit-1',
                from: 'edit-1',
                to: 'verify-1',
                text: 'Edited for tone and length',
                at: at(520),
                items: [
                    { label: 'release-notes.md', kind: 'file' },
                    { label: 'Keep it under a page', kind: 'note' },
                ],
            },
            {
                id: 'h-verify-1',
                from: 'verify-1',
                to: 'edit-2',
                text: 'Three links are broken: fix them and check again',
                at: at(604),
                items: [
                    { label: 'link-report.txt', kind: 'file' },
                    { label: 'screenshots.zip', kind: 'file', lost: true, reason: 'Over the 10 MB handoff limit' },
                    { label: '/docs/api/export answered 404', kind: 'fact' },
                ],
            },
            {
                id: 'h-edit-2',
                from: 'edit-2',
                to: 'verify-2',
                text: 'Links fixed',
                at: at(690),
                items: [{ label: 'release-notes.md', kind: 'file' }],
            },
            {
                id: 'h-verify-2',
                from: 'verify-2',
                to: 'sign-off',
                text: 'All three checks passed',
                at: at(760),
                items: [
                    { label: 'release-notes.md', kind: 'file' },
                    { label: 'Spelling, links and style passed', kind: 'fact' },
                ],
            },
        ],
    };
}

/** A relay of ten steps, wider than most screens, each handing the next a file. */
export function manyStepRelay(now: number): RunRelay {
    const names = ['Plan', 'Fetch', 'Parse', 'Clean', 'Join', 'Score', 'Rank', 'Chart', 'Write', 'Send'];
    const start = now - names.length * 60 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        id: 'run-many',
        steps: names.map((name, index): RunPart => ({
            id: name.toLowerCase(),
            name,
            caption: 'stage',
            status: index < names.length - 1 ? 'done' : 'running',
            start: at(index * 60),
            end: index < names.length - 1 ? at(index * 60 + 55) : null,
        })),
        handoffs: names.slice(1).map((name, index): RunHandoff => ({
            id: `to-${name.toLowerCase()}`,
            from: names[index].toLowerCase(),
            to: name.toLowerCase(),
            at: at(index * 60 + 55),
            items: [{ label: `${names[index].toLowerCase()}.csv`, kind: 'file' }],
        })),
    };
}

/** One handoff that passed on something of every kind, and an item of no kind, with more files than a card shows at once. */
export function everyKindRelay(now: number): RunRelay {
    const relay = twoStepRelay(now);
    const handoff: RunHandoff = {
        ...relay.handoffs[0],
        items: [
            ...['changes.json', 'areas.md', 'authors.csv', 'labels.yml', 'milestone.json', 'diffstat.txt', 'issues.json'].map(
                (label) => ({ label, kind: 'file' as const }),
            ),
            { label: 'code.example.com/acme/app/milestone/42', kind: 'source' },
            { label: 'The style guide, 2026 edition', kind: 'source' },
            { label: '23 merged changes', kind: 'fact' },
            { label: 'Group the changes by area, not by author', kind: 'decision' },
            { label: 'Billing changes need a second reviewer', kind: 'note' },
            { label: 'A label nobody filed under a kind' },
        ],
    };

    return { ...relay, handoffs: [handoff] };
}

/** Handoffs that lost what they were meant to pass on: each lost item struck through with its reason, or with none. */
export function lostItemsRelay(now: number): RunRelay {
    const relay = releaseRelay(now);

    return {
        ...relay,
        handoffs: relay.handoffs.map((handoff) =>
            handoff.id === 'h-draft'
                ? {
                      ...handoff,
                      items: [
                          { label: 'release-notes.md', kind: 'file' },
                          { label: 'draft-notes.md', kind: 'file', lost: true, reason: 'The draft stage ran out of time before saving it' },
                          { label: 'Lead with the export fix', kind: 'decision' },
                          { label: 'Which areas the readers care about', kind: 'fact', lost: true },
                      ],
                  }
                : handoff,
        ),
    };
}

/** Long names, a long message and long items, to show how a card wraps them. */
export function longTextRelay(now: number): RunRelay {
    const relay = twoStepRelay(now);

    return {
        ...relay,
        steps: [
            { ...relay.steps[0], name: 'Collect every merged change since the last tagged release of the API' },
            { ...relay.steps[1], name: 'Draft the customer-facing release notes', caption: 'a stage with a long caption' },
        ],
        handoffs: [
            {
                ...relay.handoffs[0],
                text:
                    'Twenty-three changes, grouped by area. The billing changes need a second look, because two of them ' +
                    'change how proration is shown on invoices.\nThe export fix should lead.',
                items: [
                    { label: 'https://code.example.com/acme/app/pulls?q=is%3Apr+is%3Amerged+milestone%3A4.2+sort%3Aupdated-desc', kind: 'source' },
                    { label: 'reports/2026/december/release-4.2/merged-changes-grouped-by-area-and-author.json', kind: 'file' },
                ],
            },
        ],
    };
}

/** A relay opened but not started: no steps yet. */
export function emptyRelay(): RunRelay {
    return { id: 'run-empty', steps: [], handoffs: [] };
}
