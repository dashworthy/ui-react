import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { UiAdapterProvider } from '../../adapter';
import { renderWithAdapter, testAdapter } from '../../test-support';
import { TooltipProvider } from '../tooltip';
import { VersionHistory } from './version-history';
import type { PointerMove, VersionHistoryLabels, VersionHistoryProps, VersionItem } from './version-history';

const NOW = new Date(Date.UTC(2026, 11, 22, 15, 0, 0));

const v1: VersionItem = { number: 1, author: 'Ann', savedAt: '2026-12-20T10:00:00Z', reason: 'First draft', runCount: 4 };
const v2: VersionItem = { number: 2, author: 'Bo', savedAt: '2026-12-21 09:30:00', reason: 'Adds the review gate', runCount: 1 };
const v3: VersionItem = { number: 3, author: 'Ann', savedAt: '2026-12-22T14:03:07.000000Z', reason: "Fixes the gate's question", runCount: 0 };
const versions = [v1, v2, v3];

function renderHistory(props: Partial<VersionHistoryProps> = {}, timezone = 'UTC') {
    const user = userEvent.setup({ delay: null });
    const adapter = testAdapter({ timezone });
    const view = renderWithAdapter(<VersionHistory versions={versions} now={NOW} {...props} />, adapter);
    const rerender = (next: Partial<VersionHistoryProps>) =>
        view.rerender(
            <UiAdapterProvider adapter={adapter}>
                <TooltipProvider>
                    <VersionHistory versions={versions} now={NOW} {...props} {...next} />
                </TooltipProvider>
            </UiAdapterProvider>,
        );

    return { user, rerender };
}

/** What `onPublish` and `onRollback` get after the reason, with the published version seen as the dialog opened. */
const sentFrom = (from: number | null) => ({ from, signal: expect.any(AbortSignal) });

/** The list item for version `number`. */
const item = (number: number) =>
    screen.getAllByRole('listitem').find((li) => within(li).queryByText(`Version ${number}`)) as HTMLElement;

describe('VersionHistory', () => {
    it('lists the versions newest first under its heading, each with who saved it, when, why and its runs', () => {
        renderHistory({}, 'America/New_York');

        const section = screen.getByRole('region', { name: 'Versions' });
        expect(within(section).getByRole('heading', { level: 2, name: 'Versions' })).toBeInTheDocument();

        const list = within(section).getByRole('list', { name: 'Versions' });
        const items = within(list).getAllByRole('listitem');
        expect(items.map((li) => within(li).getByText(/^Version \d$/).textContent)).toEqual([
            'Version 3',
            'Version 2',
            'Version 1',
        ]);

        expect(items[0]).toHaveTextContent('Saved by Ann');
        expect(items[0]).toHaveTextContent('56 minutes ago');
        // In the adapter's timezone, shown without hovering.
        expect(items[0]).toHaveTextContent('Dec 22, 2026, 9:03 AM');
        expect(items[0].querySelector('time')).toHaveAttribute('datetime', '2026-12-22T14:03:07.000Z');
        expect(items[0]).toHaveTextContent("Fixes the gate's question");
        expect(items[0]).toHaveTextContent('No runs');

        // A moment with no offset is UTC, as Laravel stores it.
        expect(items[1]).toHaveTextContent('1 day ago');
        expect(items[1]).toHaveTextContent('Dec 21, 2026, 4:30 AM');
        expect(items[1]).toHaveTextContent('1 run');
        expect(items[2]).toHaveTextContent('4 runs');
    });

    it('shows only what the data holds', () => {
        renderHistory({
            versions: [{ number: 1, author: 'Ann', savedAt: 'not a time', reason: '   ' }],
            onPublish: vi.fn(),
            onRollback: vi.fn(),
        });

        const only = item(1);
        expect(only).toHaveTextContent(/^Version 1Saved by Ann$/);
        expect(only.querySelector('time')).toBeNull();
        expect(within(only).queryByRole('button')).not.toBeInTheDocument();
    });

    it('has no published pointer, badges or publish actions when the host gives none, as for a worker', () => {
        renderHistory({ onPublish: vi.fn(), onRollback: vi.fn() });

        expect(screen.queryByText('Published')).not.toBeInTheDocument();
        expect(screen.queryByText('Draft')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /publish|roll back/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Publishing history' })).not.toBeInTheDocument();
    });

    it('marks the published version, and the versions newer than it as drafts', () => {
        renderHistory({ published: 2 });

        expect(within(item(2)).getByText('Published')).toBeInTheDocument();
        expect(within(item(3)).getByText('Draft')).toBeInTheDocument();
        expect(within(item(1)).queryByText(/Published|Draft/)).not.toBeInTheDocument();
    });

    it('offers to publish any version when none is published, and to roll back none', () => {
        renderHistory({ published: null, onPublish: vi.fn(), onRollback: vi.fn() });

        expect(screen.getAllByText('Draft')).toHaveLength(3);
        for (const number of [1, 2, 3]) {
            expect(screen.getByRole('button', { name: `Publish version ${number}` })).toBeInTheDocument();
        }
        expect(screen.queryByRole('button', { name: /roll back/i })).not.toBeInTheDocument();
    });

    it('offers publish on newer versions and roll back on older ones, and neither on the published one', () => {
        renderHistory({ published: 2, onPublish: vi.fn(), onRollback: vi.fn() });

        expect(within(item(3)).getByRole('button', { name: 'Publish version 3' })).toBeInTheDocument();
        expect(within(item(1)).getByRole('button', { name: 'Roll back to version 1' })).toBeInTheDocument();
        expect(within(item(2)).queryByRole('button')).not.toBeInTheDocument();
    });

    it('offers an action only when the host passes its callback', async () => {
        const onView = vi.fn();
        const { user, rerender } = renderHistory({ published: 2 });

        expect(screen.queryByRole('button')).not.toBeInTheDocument();
        expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

        rerender({ onView });
        await user.click(screen.getByRole('button', { name: 'View version 3' }));
        expect(onView).toHaveBeenCalledWith(v3);
    });

    it('publishes a newer version with a reason, then moves focus to its row', async () => {
        const onPublish = vi.fn(() => Promise.resolve());
        const { user } = renderHistory({ published: 2, onPublish });

        await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
        const dialog = screen.getByRole('dialog', { name: 'Publish version 3' });
        expect(dialog).toHaveAccessibleDescription('Version 3 replaces version 2 as the published version.');

        await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'The gate asks the right question now');
        await user.click(within(dialog).getByRole('button', { name: 'Publish version 3' }));

        expect(onPublish).toHaveBeenCalledWith(v3, 'The gate asks the right question now', sentFrom(2));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(item(3)).toHaveFocus();
    });

    it('says a first publish makes the version the published one', async () => {
        const { user } = renderHistory({ published: null, onPublish: vi.fn() });

        await user.click(screen.getByRole('button', { name: 'Publish version 1' }));

        expect(screen.getByRole('dialog')).toHaveAccessibleDescription('Version 1 becomes the published version.');
    });

    it('rolls back to an older version with a reason, through a destructive confirm', async () => {
        const onRollback = vi.fn();
        const { user } = renderHistory({ published: 2, onRollback });

        await user.click(screen.getByRole('button', { name: 'Roll back to version 1' }));
        const dialog = screen.getByRole('dialog', { name: 'Roll back to version 1' });
        expect(dialog).toHaveAccessibleDescription('Version 1 replaces version 2 as the published version.');

        const confirm = within(dialog).getByRole('button', { name: 'Roll back to version 1' });
        expect(confirm).toHaveClass('bg-destructive');

        await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Version 2 broke the gate');
        await user.click(confirm);

        expect(onRollback).toHaveBeenCalledWith(v1, 'Version 2 broke the gate', sentFrom(2));
    });

    it('keeps the dialog open with the refusal when a publish fails, and gives focus back to the button on cancel', async () => {
        const onPublish = vi.fn(() => Promise.reject(new Error('Version 3 is already published.')));
        const { user } = renderHistory({ published: 2, onPublish });

        await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Ready');
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Publish version 3' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('Version 3 is already published.');

        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(screen.getByRole('button', { name: 'Publish version 3' })).toHaveFocus();
    });

    it("shows the host's message about the reason in the dialog when it refuses a publish", async () => {
        let refuse!: (reason: unknown) => void;
        const onPublish = vi.fn(() => new Promise<void>((_, fail) => (refuse = fail)));
        const { user, rerender } = renderHistory({ published: 2, onPublish });

        await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Short');
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Publish version 3' }));

        // As an Inertia host does: the errors bag gets the message, and the visit fails.
        rerender({ published: 2, onPublish, reasonError: 'The reason must be at least 20 characters.' });
        await act(async () => refuse({ status: 422 }));

        expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveAccessibleDescription(
            'The reason must be at least 20 characters.',
        );
    });

    it('passes its reason limits to the dialog', async () => {
        const onPublish = vi.fn();
        const { user } = renderHistory({ published: 2, onPublish, reasonMinLength: 10, reasonMaxLength: 20 });

        await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Ready');
        await user.keyboard('{Control>}{Enter}{/Control}');

        expect(onPublish).not.toHaveBeenCalled();
        expect(screen.getByText('5 of 20 characters')).toBeInTheDocument();
        expect(screen.getByRole('alert')).toHaveTextContent('Give a reason of at least 10 characters.');
    });

    it('compares two versions picked by keyboard, older first, and picks no third', async () => {
        const onCompare = vi.fn();
        const { user } = renderHistory({ onCompare });

        const compare = screen.getByRole('button', { name: 'Compare' });
        expect(compare).toBeDisabled();
        expect(compare).toHaveAccessibleDescription('Pick two versions to compare.');

        within(item(3)).getByRole('checkbox', { name: 'Compare version 3' }).focus();
        await user.keyboard(' ');
        await user.click(within(item(1)).getByRole('checkbox', { name: 'Compare version 1' }));

        expect(within(item(2)).getByRole('checkbox', { name: 'Compare version 2' })).toBeDisabled();
        expect(compare).toBeEnabled();
        expect(compare).toHaveAccessibleDescription('Version 1 and version 3 picked.');

        await user.click(compare);
        expect(onCompare).toHaveBeenCalledWith(v1, v3);

        await user.click(within(item(3)).getByRole('checkbox', { name: 'Compare version 3' }));
        expect(compare).toBeDisabled();
        expect(compare).toHaveAccessibleDescription('Version 1 picked. Pick one more to compare.');
        expect(within(item(2)).getByRole('checkbox', { name: 'Compare version 2' })).toBeEnabled();
    });

    it('lists the moves of the published pointer, newest first', () => {
        const log: PointerMove[] = [
            { kind: 'publish', from: null, to: 1, by: 'Ann', at: '2026-12-20T10:05:00Z', reason: 'Ready for the team' },
            { kind: 'publish', from: 1, to: 3, by: 'Ann', at: '2026-12-22T14:10:00Z', reason: 'The new gate' },
            { kind: 'rollback', from: 3, to: 2, by: 'Bo', at: '2026-12-22T14:40:00Z', reason: 'Version 3 broke the gate' },
        ];

        renderHistory({ published: 2, pointerLog: log });

        const section = screen.getByRole('region', { name: 'Publishing history' });
        expect(within(section).getByRole('heading', { level: 3 })).toBeInTheDocument();

        const moves = within(within(section).getByRole('list')).getAllByRole('listitem');
        expect(moves).toHaveLength(3);
        expect(moves[0]).toHaveTextContent('Rolled back to version 2 (was version 3)');
        expect(moves[0]).toHaveTextContent('by Bo');
        expect(moves[0]).toHaveTextContent('20 minutes ago');
        expect(moves[0]).toHaveTextContent('Dec 22, 2026, 2:40 PM');
        expect(moves[0]).toHaveTextContent('Version 3 broke the gate');
        expect(moves[1]).toHaveTextContent('Published version 3 (was version 1)');
        expect(moves[2]).toHaveTextContent(/^Published version 1by Ann/);
    });

    it('puts a move whose time it cannot read last, with no time, and leaves out a blank reason', () => {
        renderHistory({
            published: 2,
            pointerLog: [
                { kind: 'publish', from: 1, to: 2, by: 'Bo', at: 'whenever', reason: 'Ready' },
                { kind: 'publish', from: null, to: 1, by: 'Ann', at: '2026-12-20T10:05:00Z', reason: '  ' },
            ],
        });

        const moves = within(within(screen.getByRole('region', { name: 'Publishing history' })).getByRole('list')).getAllByRole('listitem');
        expect(moves[0]).toHaveTextContent(/^Published version 1by Ann · 2 days ago · Dec 20, 2026, 10:05 AM$/);
        expect(moves[1]).toHaveTextContent(/^Published version 2 \(was version 1\)by BoReady$/);
        expect(moves[1].querySelector('time')).toBeNull();
    });

    it('says when no version has been published yet', () => {
        renderHistory({ published: null, pointerLog: [] });

        expect(within(screen.getByRole('region', { name: 'Publishing history' })).getByText('No version has been published.')).toBeInTheDocument();
    });

    it('says when there are no versions', () => {
        renderHistory({ versions: [] });

        expect(screen.getByText('No versions yet.')).toBeInTheDocument();
        expect(screen.queryByRole('list')).not.toBeInTheDocument();
    });

    it('loads more versions, shows it is loading, and moves focus to the first one loaded', async () => {
        let finish!: () => void;
        const onLoadMore = vi.fn(() => new Promise<void>((done) => (finish = done)));
        const { user, rerender } = renderHistory({ versions: [v3, v2], hasMore: true, onLoadMore });

        const more = screen.getByRole('button', { name: 'Load more versions' });
        await user.click(more);

        expect(onLoadMore).toHaveBeenCalledTimes(1);
        expect(more).toBeDisabled();
        expect(screen.getByRole('list', { name: 'Versions' })).toHaveAttribute('aria-busy', 'true');

        rerender({ versions: [v3, v2, v1], hasMore: false, onLoadMore });
        await act(async () => finish());

        expect(screen.queryByRole('button', { name: 'Load more versions' })).not.toBeInTheDocument();
        await waitFor(() => expect(item(1)).toHaveFocus());
    });

    it('loads more with a host that answers at once', async () => {
        const onLoadMore = vi.fn();
        const { user } = renderHistory({ versions: [v3], hasMore: true, onLoadMore });

        await user.click(screen.getByRole('button', { name: 'Load more versions' }));

        expect(onLoadMore).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: 'Load more versions' })).toBeEnabled();
    });

    it('takes its heading and its level', () => {
        renderHistory({ heading: 'Prompt versions', headingLevel: 3, published: null, pointerLog: [] });

        expect(screen.getByRole('heading', { level: 3, name: 'Prompt versions' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 4, name: 'Publishing history' })).toBeInTheDocument();
    });

    it('drops its focus target once a load settles, so versions that arrive later take no focus', async () => {
        const onLoadMore = vi.fn(() => Promise.resolve());
        const { user, rerender } = renderHistory({ versions: [v3, v2], hasMore: true, onLoadMore });

        const more = screen.getByRole('button', { name: 'Load more versions' });
        await user.click(more);
        await waitFor(() => expect(more).toBeEnabled());

        rerender({ versions: [v3, v2, v1], hasMore: true, onLoadMore });

        expect(item(1)).not.toHaveFocus();
    });

    it('says why loading more failed, keeps Load more, and leaves no rejection unhandled', async () => {
        const onLoadMore = vi.fn(() => Promise.reject(new Error('The server is busy. Try again in a minute.')));
        const { user } = renderHistory({ versions: [v3, v2], hasMore: true, onLoadMore });

        await user.click(screen.getByRole('button', { name: 'Load more versions' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('The server is busy. Try again in a minute.');
        expect(screen.getByRole('button', { name: 'Load more versions' })).toBeEnabled();
    });

    it('says loading more failed in general words when the rejection has no message', async () => {
        const onLoadMore = vi.fn().mockRejectedValueOnce({ status: 500 }).mockResolvedValueOnce(undefined);
        const { user } = renderHistory({ versions: [v3, v2], hasMore: true, onLoadMore });

        await user.click(screen.getByRole('button', { name: 'Load more versions' }));
        expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load more versions. Try again.");

        await user.click(screen.getByRole('button', { name: 'Load more versions' }));
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    });

    it('drops a pick whose version has left the list', async () => {
        const onCompare = vi.fn();
        const { user, rerender } = renderHistory({ onCompare });

        await user.click(within(item(1)).getByRole('checkbox', { name: 'Compare version 1' }));
        await user.click(within(item(3)).getByRole('checkbox', { name: 'Compare version 3' }));
        rerender({ onCompare, versions: [v2, v3] });

        expect(within(item(2)).getByRole('checkbox', { name: 'Compare version 2' })).toBeEnabled();
        expect(screen.getByRole('button', { name: 'Compare' })).toHaveAccessibleDescription(
            'Version 3 picked. Pick one more to compare.',
        );

        rerender({ onCompare, versions });
        expect(within(item(1)).getByRole('checkbox', { name: 'Compare version 1' })).not.toBeChecked();
    });

    it('leaves out a time a Date cannot hold, instead of failing to draw the list', () => {
        renderHistory({ versions: [{ number: 1, author: 'Ann', savedAt: 8.64e15 + 1, reason: 'First draft' }] });

        expect(item(1)).toHaveTextContent(/^Version 1Saved by AnnFirst draft$/);
        expect(item(1).querySelector('time')).toBeNull();
    });

    it('orders moves by their milliseconds, and moves at the same moment latest given first', () => {
        renderHistory({
            published: 3,
            pointerLog: [
                { kind: 'publish', from: null, to: 1, by: 'Ann', at: '2026-12-22T14:40:00.100Z', reason: 'First' },
                { kind: 'publish', from: 1, to: 2, by: 'Ann', at: '2026-12-22T14:40:00.900Z', reason: 'Second' },
                { kind: 'rollback', from: 2, to: 1, by: 'Bo', at: '2026-12-22T14:41:00Z', reason: 'Third' },
                { kind: 'publish', from: 1, to: 3, by: 'Bo', at: '2026-12-22T14:41:00Z', reason: 'Fourth' },
            ],
        });

        const moves = within(within(screen.getByRole('region', { name: 'Publishing history' })).getByRole('list')).getAllByRole('listitem');
        expect(moves.map((move) => move.lastElementChild?.textContent)).toEqual(['Fourth', 'Third', 'Second', 'First']);
    });

    it('waits on a thenable from onLoadMore as it waits on a promise', async () => {
        let settle!: () => void;
        const thenable = {
            then: (onFulfilled: () => void) => {
                settle = onFulfilled;
            },
        } as unknown as PromiseLike<void>;
        const onLoadMore = vi.fn(() => thenable);
        const { user, rerender } = renderHistory({ versions: [v3, v2], hasMore: true, onLoadMore });

        const more = screen.getByRole('button', { name: 'Load more versions' });
        await user.click(more);

        expect(more).toBeDisabled();
        expect(screen.getByRole('list', { name: 'Versions' })).toHaveAttribute('aria-busy', 'true');

        rerender({ versions: [v3, v2, v1], hasMore: false, onLoadMore });
        await act(async () => settle());

        await waitFor(() => expect(item(1)).toHaveFocus());
    });

    it('says why a thenable from onLoadMore was refused', async () => {
        const thenable = {
            then: (_onFulfilled: unknown, onRejected: (reason: unknown) => void) => {
                onRejected(new Error('The server is busy. Try again in a minute.'));
            },
        } as unknown as PromiseLike<void>;
        const { user } = renderHistory({ versions: [v3, v2], hasMore: true, onLoadMore: () => thenable });

        await user.click(screen.getByRole('button', { name: 'Load more versions' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('The server is busy. Try again in a minute.');
    });

    it('refuses, and sends nothing, when the version is no longer newer than the published one at confirm', async () => {
        const onPublish = vi.fn();
        const { user, rerender } = renderHistory({ published: 2, onPublish });

        await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'The gate asks the right question now');
        // Someone else publishes a newer version, and the host refreshes.
        rerender({ versions: [...versions, { ...v3, number: 4 }], published: 4, onPublish });
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Publish version 3' }));

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Version 3 is no longer newer than the published version.',
        );
        expect(onPublish).not.toHaveBeenCalled();
        expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('refuses, and sends nothing, when the version is no longer older than the published one at confirm', async () => {
        const onRollback = vi.fn();
        const { user, rerender } = renderHistory({ published: 2, onRollback });

        await user.click(screen.getByRole('button', { name: 'Roll back to version 1' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Version 2 broke the gate');
        rerender({ published: 1, onRollback });
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Roll back to version 1' }));

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Version 1 is no longer older than the published version.',
        );
        expect(onRollback).not.toHaveBeenCalled();
    });

    it('refuses, and stays open, when the host takes its callback away while the dialog is open', async () => {
        const { user, rerender } = renderHistory({ published: 2, onPublish: vi.fn() });

        await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'The gate asks the right question now');
        rerender({ published: 2, onPublish: undefined });
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Publish version 3' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('Version 3 can no longer be published here.');
        expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it.each([
        [1, 'The published version is now version 1.', 'Version 3 replaces version 1 as the published version.'],
        [null, 'No version is published now.', 'Version 3 becomes the published version.'],
    ])(
        'refuses once when the published version moves to %s while the dialog is open, then says and sends what it now shows',
        async (now, refusal, description) => {
            const onPublish = vi.fn();
            const { user, rerender } = renderHistory({ published: 2, onPublish });

            await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
            const dialog = screen.getByRole('dialog', { name: 'Publish version 3' });
            await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'The gate asks the right question now');
            // Someone else moves the pointer; version 3 is still newer, and the host refreshes.
            rerender({ published: now, onPublish });
            // The dialog says what it will send: the version it was opened over.
            expect(dialog).toHaveAccessibleDescription('Version 3 replaces version 2 as the published version.');

            await user.click(within(dialog).getByRole('button', { name: 'Publish version 3' }));

            expect(await within(dialog).findByRole('alert')).toHaveTextContent(refusal);
            expect(onPublish).not.toHaveBeenCalled();
            expect(dialog).toHaveAccessibleDescription(description);

            // Past the next frame and 500ms after the refusal: a new press.
            await act(() => new Promise((done) => setTimeout(done, 600)));
            await user.click(within(dialog).getByRole('button', { name: 'Publish version 3' }));

            expect(onPublish).toHaveBeenCalledWith(v3, 'The gate asks the right question now', sentFrom(now));
        },
    );

    it('sends nothing on a second single click made before the pointer refusal has settled', async () => {
        const onPublish = vi.fn();
        const { user, rerender } = renderHistory({ published: 2, onPublish });

        await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
        const dialog = screen.getByRole('dialog', { name: 'Publish version 3' });
        await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'The gate asks the right question now');
        rerender({ published: 1, onPublish });
        const confirm = within(dialog).getByRole('button', { name: 'Publish version 3' });

        // A double-click whose pointer moved more than 2 px: the browser counts two single clicks.
        fireEvent.click(confirm, { detail: 1 });
        await act(() => new Promise((done) => setTimeout(done, 120)));
        fireEvent.click(confirm, { detail: 1 });
        await act(async () => {});

        expect(onPublish).not.toHaveBeenCalled();
        expect(within(dialog).getByRole('alert')).toHaveTextContent('The published version is now version 1.');
    });

    describe('a press made before the pointer refusal was readable', () => {
        const wait = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)));

        async function moved() {
            const onPublish = vi.fn();
            const { user, rerender } = renderHistory({ published: 2, onPublish });
            await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
            const dialog = screen.getByRole('dialog', { name: 'Publish version 3' });
            const reason = within(dialog).getByRole('textbox', { name: 'Reason' });
            await user.type(reason, 'The gate asks the right question now');
            rerender({ published: 1, onPublish });

            return { onPublish, dialog, reason, confirm: within(dialog).getByRole('button', { name: 'Publish version 3' }) };
        }

        it('sends nothing on a slow double-click whose pointer moved: two single clicks 400 ms apart', async () => {
            const { onPublish, dialog, confirm } = await moved();

            fireEvent.click(confirm, { detail: 1 });
            await wait(400);
            fireEvent.click(confirm, { detail: 1 });
            await act(async () => {});

            expect(onPublish).not.toHaveBeenCalled();
            expect(within(dialog).getByRole('alert')).toHaveTextContent('The published version is now version 1.');
        });

        it('sends nothing on a double-click made just after a refused Ctrl+Enter', async () => {
            const { onPublish, reason, confirm } = await moved();

            fireEvent.keyDown(reason, { key: 'Enter', ctrlKey: true });
            await wait(100);
            fireEvent.click(confirm, { detail: 1 });
            await wait(300);
            fireEvent.click(confirm, { detail: 2 });
            await act(async () => {});

            expect(onPublish).not.toHaveBeenCalled();
        });

        it('sends nothing on a slow triple-click, 330 ms between clicks', async () => {
            const { onPublish, confirm } = await moved();

            fireEvent.click(confirm, { detail: 1 });
            await wait(330);
            fireEvent.click(confirm, { detail: 2 });
            await wait(330);
            fireEvent.click(confirm, { detail: 3 });
            await act(async () => {});

            expect(onPublish).not.toHaveBeenCalled();
        });
    });

    it('draws a version number the host passed as a string as a number, in the compare hint and the dialog', async () => {
        const flip = '\u202E';
        const odd = { ...v3, number: `3${flip}` as unknown as number };
        const { user } = renderHistory({ versions: [v1, odd], published: null, onPublish: vi.fn(), onCompare: vi.fn() });

        for (const box of screen.getAllByRole('checkbox')) {
            await user.click(box);
        }
        expect(screen.getByText(/picked\.$/).textContent).not.toContain(flip);
        expect(screen.getByRole('list').textContent).not.toContain(flip);

        const publish = screen.queryAllByRole('button', { name: /^Publish/ }).filter((b) => b !== screen.getByRole('button', { name: 'Publish version 1' }));
        expect(publish).not.toEqual([]);

        for (const button of publish) {
            expect(button).not.toHaveAccessibleName(new RegExp(flip));
            await user.click(button);
            expect(screen.getByRole('dialog').textContent).not.toContain(flip);
            await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
        }
    });

    it("shows a Laravel 422 body's message when the server refuses the move", async () => {
        const message = 'Version 2 is no longer the published version. Reload to see the current one.';
        const onPublish = vi.fn(() => Promise.reject({ message, errors: { from: [message] } }));
        const { user } = renderHistory({ published: 2, onPublish });

        await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'The gate asks the right question now');
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Publish version 3' }));

        expect(await screen.findByRole('alert')).toHaveTextContent(message);
    });

    it("moves focus to the version's row on Cancel after a refusal leaves its button gone", async () => {
        const onPublish = vi.fn();
        const { user, rerender } = renderHistory({ published: 2, onPublish });

        await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'The gate asks the right question now');
        // Someone else publishes version 3: its Publish button goes.
        rerender({ published: 3, onPublish });
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Publish version 3' }));
        await screen.findByRole('alert');
        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        await waitFor(() => expect(item(3)).toHaveFocus());
    });

    it("shows no late message from an abandoned publish in the roll back's dialog, from a host that ignores the signal", async () => {
        let refuse!: (reason: unknown) => void;
        const props = {
            published: 2,
            onPublish: vi.fn(() => new Promise<void>((_, fail) => (refuse = fail))),
            onRollback: vi.fn(),
        };
        const { user, rerender } = renderHistory(props);

        await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Short');
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Publish version 3' }));
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        await user.click(screen.getByRole('button', { name: 'Roll back to version 1' }));

        // The publish's 422 comes late, and the host fills its errors bag from it.
        rerender({ ...props, reasonError: 'The reason must be at least 20 characters.' });
        await act(async () => refuse({ status: 422 }));

        const dialog = screen.getByRole('dialog', { name: 'Roll back to version 1' });
        expect(within(dialog).getByRole('textbox', { name: 'Reason' })).not.toHaveAttribute('aria-invalid', 'true');
        expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    });

    it('shows each version label as a number, whatever the host passes', () => {
        const flip = '\u202E';
        renderHistory({
            published: 1,
            pointerLog: [
                {
                    kind: 'publish',
                    from: `2${flip}` as unknown as number,
                    to: `1${flip}` as unknown as number,
                    by: 'Ann',
                    at: '2026-12-21T10:00:00Z',
                    reason: '',
                },
            ],
        });

        const log = screen.getByRole('region', { name: 'Publishing history' });

        expect(log.textContent).not.toContain(flip);
    });

    it("shows no host message from another action's refusal: a publish's 422, then a roll back's 500", async () => {
        const refusals: ((reason: unknown) => void)[] = [];
        const refuse = () => new Promise<void>((_, fail) => refusals.push(fail));
        const props = { published: 2, onPublish: vi.fn(refuse), onRollback: vi.fn(refuse) };
        const { user, rerender } = renderHistory(props);

        await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Short');
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Publish version 3' }));
        // As an Inertia host does: the errors bag gets the message, and the visit fails.
        rerender({ ...props, reasonError: 'The reason must be at least 20 characters.' });
        await act(async () => refusals[0]({ status: 422 }));
        expect(screen.getByRole('alert')).toHaveTextContent('The reason must be at least 20 characters.');
        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        await user.click(screen.getByRole('button', { name: 'Roll back to version 1' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Version 2 broke the gate on every run');
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Roll back to version 1' }));
        // A 500 leaves Inertia's errors bag as it was.
        await act(async () => refusals[1]({ status: 500 }));

        expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveAccessibleDescription(
            "That didn't work. Try again.",
        );
    });

    it('abandons a publish that never settles with Cancel: aborts its signal, and its late result moves no focus', async () => {
        let resolve!: () => void;
        const onPublish = vi.fn(
            (_version: VersionItem, _reason: string, _sent: { signal: AbortSignal }) =>
                new Promise<void>((done) => (resolve = done)),
        );
        const { user } = renderHistory({ published: 2, onPublish, onRollback: vi.fn() });

        await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'The gate asks the right question now');
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Publish version 3' }));
        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(onPublish.mock.calls[0][2].signal.aborted).toBe(true);
        expect(screen.getByRole('button', { name: 'Publish version 3' })).toHaveFocus();

        // The publish resolves late, while another action's dialog is open.
        await user.click(screen.getByRole('button', { name: 'Roll back to version 1' }));
        await act(async () => resolve());
        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        await waitFor(() => expect(screen.getByRole('button', { name: 'Roll back to version 1' })).toHaveFocus());
    });

    it('says loading more failed, and stays usable, when the rejection carries a message that is not a string', async () => {
        const onLoadMore = vi.fn(() => Promise.reject(Object.assign(new Error(), { message: { text: 'Busy' } })));
        const { user } = renderHistory({ versions: [v3, v2], hasMore: true, onLoadMore });

        await user.click(screen.getByRole('button', { name: 'Load more versions' }));

        expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load more versions. Try again.");
        expect(screen.getByRole('button', { name: 'Load more versions' })).toBeEnabled();
    });

    it('keeps each author, mover and reason from reordering the text around it', () => {
        const flip = '\u202E';
        renderHistory({
            versions: [{ ...v1, author: `Mallory${flip}`, reason: `Fixes it${flip}` }],
            published: 1,
            pointerLog: [{ kind: 'publish', from: null, to: 1, by: `Mallory${flip}`, at: '2026-12-21T10:00:00Z', reason: `Ships it${flip}` }],
        });

        const isolated = [...document.querySelectorAll('bdi')].map((element) => element.textContent);

        expect(isolated).toEqual(
            expect.arrayContaining([`Mallory${flip}`, `Fixes it${flip}`, `Ships it${flip}`]),
        );
        expect(isolated.filter((text) => text === `Mallory${flip}`)).toHaveLength(2);
        // What follows a name is outside it: who and when stay in order.
        expect(item(1).querySelector('bdi')?.nextSibling?.textContent).toMatch(/^ · /);
    });

    it("keeps an abandoned publish's late 422 out of a roll back that only its own pointer check refused", async () => {
        let refuse!: (reason: unknown) => void;
        const props = {
            published: 2,
            onPublish: vi.fn(() => new Promise<void>((_, fail) => (refuse = fail))),
            onRollback: vi.fn(),
        };
        const { user, rerender } = renderHistory(props);

        await user.click(screen.getByRole('button', { name: 'Publish version 3' }));
        await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'Short');
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Publish version 3' }));
        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        await user.click(screen.getByRole('button', { name: 'Roll back to version 1' }));
        const dialog = screen.getByRole('dialog', { name: 'Roll back to version 1' });
        await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Version 2 broke the gate on every run');
        // The pointer moves, so the dialog's own check refuses: the dialog has sent, but the host has not.
        rerender({ ...props, published: 3 });
        await user.click(within(dialog).getByRole('button', { name: 'Roll back to version 1' }));
        expect(await within(dialog).findByRole('alert')).toHaveTextContent('The published version is now version 3.');

        // The abandoned publish's 422 comes late, and the host fills its errors bag from it.
        rerender({ ...props, published: 3, reasonError: 'The reason must be at least 20 characters.' });
        await act(async () => refuse({ status: 422 }));

        expect(within(dialog).getByRole('alert')).toHaveTextContent('The published version is now version 3.');
        expect(props.onRollback).not.toHaveBeenCalled();
    });

    describe('with the delay a browser puts between events', () => {
        // `delay: null` runs a double-click's two clicks before the first send settles, which hides
        // a second click that lands on Confirm once the pointer refusal has enabled it again.

        it('sends nothing on the second click of a double-click that the pointer refusal answered', async () => {
            const onPublish = vi.fn();
            const { user: setupUser, rerender } = renderHistory({ published: 2, onPublish });
            const user = userEvent.setup();

            await setupUser.click(screen.getByRole('button', { name: 'Publish version 3' }));
            const dialog = screen.getByRole('dialog', { name: 'Publish version 3' });
            await setupUser.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'The gate asks the right question now');
            rerender({ published: 1, onPublish });

            await user.dblClick(within(dialog).getByRole('button', { name: 'Publish version 3' }));

            expect(onPublish).not.toHaveBeenCalled();
            expect(within(dialog).getByRole('alert')).toHaveTextContent('The published version is now version 1.');
        });

        it('publishes once on a single click', async () => {
            const onPublish = vi.fn(() => Promise.resolve());
            const { user: setupUser } = renderHistory({ published: 2, onPublish });
            const user = userEvent.setup();

            await setupUser.click(screen.getByRole('button', { name: 'Publish version 3' }));
            await setupUser.type(screen.getByRole('textbox', { name: 'Reason' }), 'The gate asks the right question now');
            await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Publish version 3' }));

            expect(onPublish).toHaveBeenCalledTimes(1);
            expect(onPublish).toHaveBeenCalledWith(v3, 'The gate asks the right question now', sentFrom(2));
            await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        });
    });

    it('draws no reason, for a version or a move, made only of invisible characters', () => {
        const invisible = '\u200B\u2060\u3164'.repeat(7);

        renderHistory({
            versions: [{ number: 1, author: 'Ann', savedAt: 'not a time', reason: invisible }],
            published: 1,
            pointerLog: [{ kind: 'publish', from: null, to: 1, by: 'Ann', at: 'not a time', reason: invisible }],
        });

        expect(item(1).textContent).toBe('Version 1PublishedSaved by Ann');
        expect(screen.getByRole('region', { name: 'Publishing history' }).textContent).toBe(
            'Publishing historyPublished version 1by Ann',
        );
    });
});

/** Every word of the history in French, so a test can tell each from the English it replaces. */
const FRENCH: VersionHistoryLabels = {
    noVersions: 'Aucune version pour l’instant.',
    version: (number) => `Version n° ${number}`,
    published: 'Publiée',
    draft: 'Brouillon',
    savedBy: (author) => <>Enregistrée par {author}</>,
    runs: (count) => (count === 0 ? 'Aucune exécution' : count === 1 ? '1 exécution' : `${count} exécutions`),
    relativeTime: (thenMs, nowMs) => `il y a ${Math.floor((nowMs - thenMs) / 60_000)} min`,
    dateTime: (ms, timeZone) => `le ${new Date(ms).toISOString().slice(0, 16)} (${timeZone})`,
    compare: 'Comparer',
    compareVersion: (number) => `Comparer la version ${number}`,
    pickTwo: 'Choisissez deux versions à comparer.',
    pickedOne: (number) => `Version ${number} choisie. Choisissez-en une autre.`,
    pickedTwo: (older, newer) => `Versions ${older} et ${newer} choisies.`,
    view: 'Voir',
    viewVersion: (number) => `Voir la version ${number}`,
    publish: 'Publier',
    publishVersion: (number) => `Publier la version ${number}`,
    rollBack: 'Revenir',
    rollBackTo: (number) => `Revenir à la version ${number}`,
    becomesPublished: (number) => `La version ${number} devient la version publiée.`,
    replacesPublished: (number, from) => `La version ${number} remplace la version ${from}.`,
    cannotPublish: (number) => `La version ${number} ne peut plus être publiée ici.`,
    cannotRollBack: (number) => `On ne peut plus revenir à la version ${number} ici.`,
    notNewer: (number) => `La version ${number} n’est plus plus récente que la version publiée.`,
    notOlder: (number) => `La version ${number} n’est plus plus ancienne que la version publiée.`,
    noneNowPublished: 'Aucune version n’est publiée maintenant.',
    nowPublished: (number) => `La version publiée est maintenant la version ${number}.`,
    cancel: 'Annuler',
    reason: 'Raison',
    reasonDialog: { counter: (length, maxLength) => `${length} caractères sur ${maxLength}` },
    loadMore: 'Charger plus de versions',
    loadFailed: 'Impossible de charger plus de versions.',
    publishingHistory: 'Historique des publications',
    nonePublished: 'Aucune version n’a été publiée.',
    publishedMove: (to, from) => `Version ${to} publiée${from === null ? '' : ` (avant : ${from})`}`,
    rolledBackMove: (to, from) => `Retour à la version ${to}${from === null ? '' : ` (avant : ${from})`}`,
    movedBy: (by) => <>par {by}</>,
};

describe('VersionHistory in the words its labels give', () => {
    /** The list item whose title is `title`. */
    const titled = (title: string) => screen.getAllByRole('listitem').find((li) => within(li).queryByText(title)) as HTMLElement;

    it('words its list, its badges, its actions, its compare hint and its publishing history from labels', async () => {
        const onLoadMore = vi.fn(() => Promise.reject({ status: 500 }));
        const { user } = renderHistory({
            labels: FRENCH,
            published: 2,
            pointerLog: [
                { kind: 'publish', from: null, to: 1, by: 'Ann', at: '2026-12-20T10:05:00Z', reason: '' },
                { kind: 'publish', from: 1, to: 3, by: 'Ann', at: '2026-12-22T14:10:00Z', reason: '' },
                { kind: 'rollback', from: 3, to: 2, by: 'Bo', at: '2026-12-22T14:40:00Z', reason: '' },
            ],
            onView: vi.fn(),
            onCompare: vi.fn(),
            onPublish: vi.fn(),
            onRollback: vi.fn(),
            hasMore: true,
            onLoadMore,
        });

        const newest = titled('Version n° 3');
        expect(newest).toHaveTextContent('Enregistrée par Ann · il y a 56 min · le 2026-12-22T14:03 (UTC) · Aucune exécution');
        expect(newest.querySelector('bdi')).toHaveTextContent(/^Ann$/);
        expect(within(newest).getByText('Brouillon')).toBeInTheDocument();
        expect(titled('Version n° 2')).toHaveTextContent('1 exécution');
        expect(within(titled('Version n° 2')).getByText('Publiée')).toBeInTheDocument();
        expect(titled('Version n° 1')).toHaveTextContent('4 exécutions');

        const view = within(newest).getByRole('button', { name: 'Voir la version 3' });
        expect(view).toHaveTextContent(/^Voir$/);
        expect(within(newest).getByRole('button', { name: 'Publier la version 3' })).toHaveTextContent(/^Publier$/);
        expect(within(titled('Version n° 1')).getByRole('button', { name: 'Revenir à la version 1' })).toHaveTextContent(/^Revenir$/);

        const compare = screen.getByRole('button', { name: 'Comparer' });
        expect(compare).toHaveAccessibleDescription('Choisissez deux versions à comparer.');
        await user.click(within(newest).getByRole('checkbox', { name: 'Comparer la version 3' }));
        expect(compare).toHaveAccessibleDescription('Version 3 choisie. Choisissez-en une autre.');
        await user.click(within(titled('Version n° 1')).getByRole('checkbox', { name: 'Comparer la version 1' }));
        expect(compare).toHaveAccessibleDescription('Versions 1 et 3 choisies.');

        const log = screen.getByRole('region', { name: 'Historique des publications' });
        const moves = within(within(log).getByRole('list')).getAllByRole('listitem');
        expect(moves.map((move) => move.textContent)).toEqual([
            'Retour à la version 2 (avant : 3)par Bo · il y a 20 min · le 2026-12-22T14:40 (UTC)',
            'Version 3 publiée (avant : 1)par Ann · il y a 50 min · le 2026-12-22T14:10 (UTC)',
            'Version 1 publiéepar Ann · il y a 3175 min · le 2026-12-20T10:05 (UTC)',
        ]);
        expect(moves[0].querySelector('bdi')).toHaveTextContent(/^Bo$/);

        await user.click(screen.getByRole('button', { name: 'Charger plus de versions' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Impossible de charger plus de versions.');
    });

    it('words an empty list and an empty publishing history from labels', () => {
        renderHistory({ labels: FRENCH, versions: [], published: null, pointerLog: [] });

        expect(screen.getByText('Aucune version pour l’instant.')).toBeInTheDocument();
        expect(within(screen.getByRole('region', { name: 'Historique des publications' })).getByText('Aucune version n’a été publiée.')).toBeInTheDocument();
    });

    it('words its publish and roll back dialogs, and what they refuse, from labels', async () => {
        const props = { labels: FRENCH, published: 2, onPublish: vi.fn(), onRollback: vi.fn(), reasonMaxLength: 100 };
        const { user, rerender } = renderHistory(props);
        const dialog = () => screen.getByRole('dialog');
        const confirmIn = (name: string) => within(dialog()).getByRole('button', { name });
        /** Presses Confirm after an edit of the reason, so a press is never one made before the last refusal showed. */
        const confirm = async (name: string) => {
            await user.type(within(dialog()).getByRole('textbox', { name: 'Raison' }), '.');
            await user.click(confirmIn(name));
        };

        await user.click(screen.getByRole('button', { name: 'Publier la version 3' }));
        expect(screen.getByRole('dialog', { name: 'Publier la version 3' })).toHaveAccessibleDescription('La version 3 remplace la version 2.');
        expect(screen.getByText('0 caractères sur 100')).toBeInTheDocument();

        rerender({ ...props, published: 1 });
        await confirm('Publier la version 3');
        expect(within(dialog()).getByRole('alert')).toHaveTextContent('La version publiée est maintenant la version 1.');
        expect(dialog()).toHaveAccessibleDescription('La version 3 remplace la version 1.');

        rerender({ ...props, published: null });
        await confirm('Publier la version 3');
        expect(within(dialog()).getByRole('alert')).toHaveTextContent('Aucune version n’est publiée maintenant.');
        expect(dialog()).toHaveAccessibleDescription('La version 3 devient la version publiée.');

        rerender({ ...props, published: 3 });
        await confirm('Publier la version 3');
        expect(within(dialog()).getByRole('alert')).toHaveTextContent('La version 3 n’est plus plus récente que la version publiée.');

        rerender({ ...props, published: null, onPublish: undefined });
        await confirm('Publier la version 3');
        expect(within(dialog()).getByRole('alert')).toHaveTextContent('La version 3 ne peut plus être publiée ici.');
        expect(props.onPublish).not.toHaveBeenCalled();

        await user.click(within(dialog()).getByRole('button', { name: 'Annuler' }));
        rerender(props);
        await user.click(screen.getByRole('button', { name: 'Revenir à la version 1' }));
        expect(screen.getByRole('dialog', { name: 'Revenir à la version 1' })).toBeInTheDocument();

        rerender({ ...props, published: 1 });
        await confirm('Revenir à la version 1');
        expect(within(dialog()).getByRole('alert')).toHaveTextContent('La version 1 n’est plus plus ancienne que la version publiée.');

        rerender({ ...props, onRollback: undefined });
        await confirm('Revenir à la version 1');
        expect(within(dialog()).getByRole('alert')).toHaveTextContent('On ne peut plus revenir à la version 1 ici.');
        expect(props.onRollback).not.toHaveBeenCalled();
    });

    it('gives each label a version number and a run count as numbers, whatever the host passes', () => {
        const version = vi.fn((number: number) => `v${number}`);
        const runs = vi.fn((count: number) => `${count} exécutions`);

        renderHistory({ labels: { version, runs }, versions: [{ ...v3, number: '3' as unknown as number, runCount: '0' as unknown as number }] });

        expect(version).toHaveBeenCalledWith(3);
        expect(version).not.toHaveBeenCalledWith('3');
        expect(runs).toHaveBeenCalledWith(0);
        expect(runs).not.toHaveBeenCalledWith('0');
    });

    it('keeps the English for each word its labels leave out', () => {
        renderHistory({ labels: { published: 'Publiée' }, published: 2 });

        expect(within(item(2)).getByText('Publiée')).toBeInTheDocument();
        expect(within(item(3)).getByText('Draft')).toBeInTheDocument();
        expect(item(3)).toHaveTextContent('Saved by Ann · 56 minutes ago');
    });
});
