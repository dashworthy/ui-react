import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as sequence from '../../lib/runs/sequence';
import type { SequenceMessage } from '../../lib/runs/types';
import { SequenceDiagram } from './sequence-diagram';

/*
 | Each row's words are worked out as the row draws, so how often
 | describeMessage runs is how often rows draw. A tick of the viewer's clock
 | draws the live rows again and no others.
 */
vi.mock('../../lib/runs/sequence', async (original) => {
    const actual = await original<typeof import('../../lib/runs/sequence')>();

    return { ...actual, describeMessage: vi.fn(actual.describeMessage) };
});

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);

afterEach(() => {
    vi.useRealTimers();
});

describe('SequenceDiagram ticks', () => {
    it('draws only the live rows again on a tick', () => {
        vi.useFakeTimers({ now: T0 + 5_000 });

        const messages: SequenceMessage[] = Array.from({ length: 2_000 }, (_, index) => ({
            id: `m${index}`,
            from: 'a',
            to: 'b',
            label: `Message ${index}`,
            at: new Date(T0 + index).toISOString(),
            status: index === 0 ? 'running' : 'done',
        }));

        render(
            <SequenceDiagram
                sequence={{
                    participants: [
                        { id: 'a', name: 'A', kind: 'worker' },
                        { id: 'b', name: 'B', kind: 'tool' },
                    ],
                    messages,
                }}
            />,
        );

        const described = vi.mocked(sequence.describeMessage);

        described.mockClear();
        act(() => vi.advanceTimersByTime(1_000));

        expect(described).toHaveBeenCalledTimes(1);
        expect(described.mock.calls[0][0].id).toBe('m0');
    });
});
