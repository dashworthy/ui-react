import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SAMPLE_PEOPLE } from '../../sample-people';
import { VersionTimeline } from './version-timeline';
import type { VersionTimelineItem, VersionTimelineProps } from './version-timeline';

/** Version `number`, saved by the first sample person, with `added` and `removed` lines. */
const version = (number: number, added: number, removed: number): VersionTimelineItem => ({
    number,
    title: `Version ${number}`,
    byline: `${SAMPLE_PEOPLE[0]} · ${number} days ago`,
    reason: `Reason ${number}`,
    changes: { added, removed },
});

const items = [version(5, 1, 0), version(4, 2, 1), version(3, 0, 3), version(2, 4, 0), version(1, 7, 0)];

/** The row of version `number`. */
const row = (number: number) => screen.getByRole('button', { name: new RegExp(`^Version ${number}\\b`) });

function renderTimeline(props: Partial<VersionTimelineProps> = {}) {
    const onPick = vi.fn();

    render(<VersionTimeline items={items} from={4} to={5} onPick={onPick} {...props} />);

    return { onPick };
}

/** A host that holds `shown` versions at first, and loads the rest in pages of two, failing the first time if asked. */
function Paged({ shown, failFirst = false }: { shown: number; failFirst?: boolean }) {
    const [count, setCount] = useState(shown);
    const [tries, setTries] = useState(0);

    return (
        <VersionTimeline
            items={items.slice(0, count)}
            from={4}
            to={5}
            onPick={() => {}}
            hasMore={count < items.length}
            onLoadMore={() => {
                setTries(tries + 1);

                if (failFirst && tries === 0) {
                    return Promise.reject(new Error('Offline'));
                }

                setCount(count + 2);

                return Promise.resolve();
            }}
        />
    );
}

describe('VersionTimeline', () => {
    it('lists the versions newest first, each with its title, changes, byline and reason', () => {
        renderTimeline();

        const rows = within(screen.getByRole('list')).getAllByRole('listitem');

        expect(rows.map((each) => within(each).getByRole('button').textContent?.split('+')[0])).toEqual([
            'Version 5To',
            'Version 4From',
            'Version 3',
            'Version 2',
            'Version 1',
        ]);
        expect(row(4)).toHaveTextContent('+2 −1');
        expect(row(4)).toHaveTextContent('2 added, 1 removed');
        expect(row(4)).toHaveTextContent(`${SAMPLE_PEOPLE[0]} · 4 days ago`);
        expect(row(4)).toHaveTextContent('Reason 4');
    });

    it('presses the version compared to, and only that one', () => {
        renderTimeline({ from: 2, to: 4 });

        expect(screen.getAllByRole('button', { pressed: true })).toEqual([row(4)]);
        expect(within(row(4)).getByText('To')).toBeInTheDocument();
        expect(within(row(2)).getByText('From')).toBeInTheDocument();
    });

    it('fills the rail from just after From up to To, either way round', () => {
        const rails = () => [...document.querySelectorAll('[data-rail]')].map((dot) => dot.getAttribute('data-rail'));

        renderTimeline({ from: 2, to: 4 });
        expect(rails()).toEqual(['outside', 'between', 'between', 'from', 'outside']);
    });

    it('picks a version by its number when it is pressed, the pressed one too', async () => {
        const user = userEvent.setup();
        const { onPick } = renderTimeline();

        await user.click(row(3));
        await user.click(row(5));

        expect(onPick.mock.calls).toEqual([[3], [5]]);
    });

    it('offers Load more only while there are more versions and a way to load them', () => {
        const { unmount } = render(<VersionTimeline items={items} from={4} to={5} onPick={() => {}} hasMore />);

        expect(screen.queryByRole('button', { name: 'Load more versions' })).toBeNull();
        unmount();

        render(<VersionTimeline items={items} from={4} to={5} onPick={() => {}} onLoadMore={() => Promise.resolve()} />);
        expect(screen.queryByRole('button', { name: 'Load more versions' })).toBeNull();
    });

    it('moves focus to the first version each load brings, and drops Load more once none are left', async () => {
        const user = userEvent.setup();

        render(<Paged shown={1} />);

        await user.click(screen.getByRole('button', { name: 'Load more versions' }));
        await waitFor(() => expect(row(4)).toHaveFocus());

        await user.click(screen.getByRole('button', { name: 'Load more versions' }));
        await waitFor(() => expect(row(2)).toHaveFocus());
        expect(screen.queryByRole('button', { name: 'Load more versions' })).toBeNull();
    });

    it('says when the older versions do not load, and takes the alert away when a second try loads them', async () => {
        const user = userEvent.setup();

        render(<Paged shown={2} failFirst />);

        await user.click(screen.getByRole('button', { name: 'Load more versions' }));
        expect(await screen.findByRole('alert')).toHaveTextContent("The older versions didn't load. Try again.");
        expect(screen.queryByText('Version 3')).toBeNull();

        await user.click(screen.getByRole('button', { name: 'Load more versions' }));
        await waitFor(() => expect(row(3)).toHaveFocus());
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('takes each word it is given and keeps the English for each left out or undefined', () => {
        renderTimeline({ labels: { to: 'À', changes: (added, removed) => `+${added} / -${removed} lignes`, from: undefined }, hasMore: true, onLoadMore: () => Promise.resolve() });

        expect(within(row(5)).getByText('À')).toBeInTheDocument();
        expect(within(row(4)).getByText('From')).toBeInTheDocument();
        expect(row(4)).toHaveTextContent('+2 / -1 lignes');
        expect(screen.getByRole('button', { name: 'Load more versions' })).toBeInTheDocument();
    });
});
