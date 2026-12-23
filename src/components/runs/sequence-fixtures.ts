import type { RunSequence, SequenceFrame, SequenceMessage, SequenceParticipant } from '../../lib/runs/types';

/*
 | Sequences for the sequence diagram's stories and tests, built back from
 | `now` so their times read as a run under way. They tell the release-notes
 | run of run-fixtures.ts as messages: a stage hands on to the next, a stage
 | calls its commands and they answer, and a gate calls on a person.
 */

const SECOND = 1_000;

/** A moment `seconds` after `start`, as an ISO string, the form an app's JSON sends. */
const after = (start: number, seconds: number) => new Date(start + seconds * SECOND).toISOString();

const you: SequenceParticipant = { id: 'you', name: 'You', kind: 'person', caption: 'reviewer' };
const stage = (id: string, name: string): SequenceParticipant => ({ id, name, kind: 'worker', caption: 'stage' });
const command = (id: string): SequenceParticipant => ({ id, name: id, kind: 'tool', caption: 'command' });

/** A call from one participant to another. */
const call = (id: string, from: string, to: string, label: string, at: string, extra: Partial<SequenceMessage> = {}): SequenceMessage => ({
    id,
    from,
    to,
    label,
    at,
    kind: 'call',
    ...extra,
});

/** A reply to the call `replyTo`, from the participant called back to the caller. */
const reply = (
    id: string,
    from: string,
    to: string,
    label: string,
    at: string,
    replyTo: string,
    extra: Partial<SequenceMessage> = {},
): SequenceMessage => ({
    id,
    from,
    to,
    label,
    at,
    kind: 'reply',
    replyTo,
    ...extra,
});

/** Each message in `messages`, inside `frames` as well as any it is already in. */
const within = (frames: readonly SequenceFrame[], messages: readonly SequenceMessage[]): SequenceMessage[] =>
    messages.map((message) => ({ ...message, frames: [...frames, ...(message.frames ?? [])] }));

/** A verify visit: three checks run in parallel, each called and answered. */
function verifyChecks(
    visit: number,
    at: (seconds: number) => string,
    from: number,
    links: Partial<SequenceMessage>,
    style: Partial<SequenceMessage>,
): SequenceMessage[] {
    const frame: SequenceFrame = { id: `verify-${visit}`, kind: 'parallel', label: 'Verify branches' };

    return within(
        [frame],
        [
            call(`spelling-${visit}`, 'verify', 'check-spelling', 'npm run spelling', at(from)),
            call(`links-${visit}`, 'verify', 'check-links', 'npm run links', at(from + 1)),
            call(`style-${visit}`, 'verify', 'check-style', 'npm run style', at(from + 2)),
            reply(`spelling-${visit}-result`, 'check-spelling', 'verify', 'exit 0', at(from + 28), `spelling-${visit}`),
            reply(`links-${visit}-result`, 'check-links', 'verify', 'exit 0', at(from + 84), `links-${visit}`, links),
            reply(`style-${visit}-result`, 'check-style', 'verify', 'exit 0', at(from + 84), `style-${visit}`, style),
        ],
    );
}

const releaseParticipants: SequenceParticipant[] = [
    you,
    stage('collect', 'Collect'),
    stage('draft', 'Draft'),
    stage('edit', 'Edit'),
    stage('verify', 'Verify'),
    command('check-spelling'),
    command('check-links'),
    command('check-style'),
    stage('sign-off', 'Sign-off'),
];

/**
 * The release-notes run in flight, 13 minutes in: collected, drafted and
 * edited; verified in three parallel checks, where the links check failed
 * and the style check was cancelled; looped back to a second edit and
 * verify, which passed; and now the sign-off gate asks a person, who has not
 * answered.
 */
export function releaseSequence(now: number): RunSequence {
    const start = now - 780 * SECOND;
    const at = (seconds: number) => after(start, seconds);
    const loop: SequenceFrame = { id: 'edit-loop', kind: 'loop', label: 'Until verify passes' };

    return {
        participants: releaseParticipants,
        messages: [
            call('collect-draft', 'collect', 'draft', 'next', at(72), { detail: '23 changes, grouped by area' }),
            call('draft-edit', 'draft', 'edit', 'next', at(410)),
            ...within(
                [loop],
                [
                    call('edit-verify-1', 'edit', 'verify', 'next', at(470)),
                    ...verifyChecks(
                        1,
                        at,
                        470,
                        {
                            label: 'exit 1',
                            status: 'failed',
                            detail: '3 links answered 404: /docs/api/export, /docs/api/import, /blog/4-1',
                        },
                        { label: 'cancelled', status: 'stopped' },
                    ),
                    call('verify-edit', 'verify', 'edit', 'fix', at(556), { detail: 'The links check failed' }),
                    call('edit-verify-2', 'edit', 'verify', 'next', at(640)),
                    ...verifyChecks(2, at, 640, {}, {}),
                ],
            ),
            call('verify-sign-off', 'verify', 'sign-off', 'next', at(726)),
            call('sign-off-ask', 'sign-off', 'you', 'Publish the release notes for 4.2?', at(728), {
                status: 'needs-person',
            }),
        ],
    };
}

/** A short run from start to end with no failure, no wait and no frame: three stages and a command. */
export function plainSequence(now: number): RunSequence {
    const start = now - 300 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        participants: [stage('collect', 'Collect'), stage('draft', 'Draft'), command('check-spelling'), stage('publish', 'Publish')],
        messages: [
            call('collect-draft', 'collect', 'draft', 'next', at(40)),
            call('spelling', 'draft', 'check-spelling', 'npm run spelling', at(180)),
            reply('spelling-result', 'check-spelling', 'draft', 'exit 0', at(205), 'spelling'),
            call('draft-publish', 'draft', 'publish', 'next', at(210)),
        ],
    };
}

/**
 * A run that failed: its test command answered with a failure, the stage
 * gave up after a retry, and the deploy it called never started.
 */
export function failedSequence(now: number): RunSequence {
    const start = now - 420 * SECOND;
    const at = (seconds: number) => after(start, seconds);
    const retry: SequenceFrame = { id: 'test-retry', kind: 'retry', label: 'Up to 2 attempts' };

    return {
        participants: [stage('build', 'Build'), command('npm-test'), stage('deploy', 'Deploy'), command('deploy.sh')],
        messages: [
            ...within(
                [retry],
                [
                    call('test-1', 'build', 'npm-test', 'npm test', at(60)),
                    reply('test-1-result', 'npm-test', 'build', 'exit 1', at(150), 'test-1', {
                        status: 'failed',
                        detail: '2 tests failed',
                    }),
                    call('test-2', 'build', 'npm-test', 'npm test', at(152)),
                    reply('test-2-result', 'npm-test', 'build', 'exit 1', at(240), 'test-2', {
                        status: 'failed',
                        detail: '2 tests failed',
                    }),
                ],
            ),
            call('build-deploy', 'build', 'deploy', 'next', at(242)),
            call('deploy', 'deploy', 'deploy.sh', './deploy.sh', at(244), {
                status: 'failed',
                detail: 'deploy.sh: command not found',
            }),
        ],
    };
}

/**
 * A run waiting on others: its review gate asks a person to approve the
 * plan, and its publish stage waits for another run, the docs build, to
 * finish.
 */
export function waitingSequence(now: number): RunSequence {
    const start = now - 900 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        participants: [
            you,
            stage('plan', 'Plan'),
            stage('review', 'Review'),
            stage('publish', 'Publish'),
            { id: 'docs-build', name: 'Docs build', kind: 'external', caption: 'another run' },
        ],
        messages: [
            call('plan-review', 'plan', 'review', 'next', at(120)),
            call('review-ask', 'review', 'you', 'Approve the plan?', at(125), { status: 'needs-person' }),
            call('publish-wait', 'publish', 'docs-build', 'Wait for the docs build', at(130), { status: 'waiting' }),
        ],
    };
}

/** A run under way: its links check has run for 42 seconds and not answered yet. */
export function liveSequence(now: number): RunSequence {
    const start = now - 90 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        participants: [stage('edit', 'Edit'), stage('verify', 'Verify'), command('check-links')],
        messages: [
            call('edit-verify', 'edit', 'verify', 'next', at(46)),
            call('links', 'verify', 'check-links', 'npm run links', at(48), {
                status: 'running',
                detail: 'Checked 112 of 240 links',
            }),
        ],
    };
}

/** A run opened, with its stages known, before any of them has sent a message. */
export function emptySequence(): RunSequence {
    return { participants: [stage('collect', 'Collect'), stage('draft', 'Draft')], messages: [] };
}

/** Names and labels far longer than a column, which the diagram cuts short and gives in full on hover. */
export function longNamesSequence(now: number): RunSequence {
    const start = now - 200 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        participants: [
            {
                id: 'gather',
                name: 'Gather every merged change since the last release tag',
                kind: 'worker',
                caption: 'stage with a long caption that goes on',
                description: 'Reads the merged pull requests between the two tags.',
            },
            { id: 'summarise', name: 'Summarise the changes for customers in plain English', kind: 'worker' },
            { id: 'linter', name: 'vale --config=.github/styles/vale.ini --minAlertLevel=warning docs/', kind: 'tool' },
        ],
        messages: [
            call('gather-summarise', 'gather', 'summarise', 'A grouped list of forty-one changes across nine areas', at(60)),
            call('lint', 'summarise', 'linter', 'Check the summary against the house style guide', at(150)),
            reply('lint-result', 'linter', 'summarise', 'Seven warnings about passive voice and long sentences', at(170), 'lint'),
            call('summarise-self', 'summarise', 'summarise', 'Rewrite the seven sentences the style check flagged', at(172)),
        ],
    };
}
