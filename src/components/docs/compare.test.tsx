import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Compare } from './compare';

describe('Compare', () => {
    it('shows the wrong way, then the right way, each under its title', () => {
        const { container } = render(
            <Compare
                wrong={{
                    title: 'Without --handoff',
                    lang: 'text',
                    code: '$ loom advance r-0001 --to build --reason "small fix"\nloom: give --handoff to leave the agent stage triage',
                }}
                right={{
                    title: 'With --handoff',
                    lang: 'text',
                    code: '$ loom advance r-0001 --to build --reason "small fix" --handoff "The redirect drops the page"\nr-0001 waits at build (visit 1)',
                }}
            />,
        );

        const [wrong, right] = [...container.querySelectorAll('p')];

        expect(wrong).toHaveTextContent('✕Without --handoff');
        expect(right).toHaveTextContent('✓With --handoff');
        const terminals = screen.getAllByRole('region', { name: 'terminal' });

        expect(terminals).toHaveLength(2);
        expect(terminals[0]).toHaveTextContent('loom: give --handoff');
        expect(terminals[1]).toHaveTextContent('r-0001 waits at build (visit 1)');
    });

    it('names a side Wrong or Right without a title, and takes React content as one', () => {
        const { container } = render(
            <Compare
                wrong={{ lang: 'yaml', code: 'at: leave' }}
                right={{
                    title: (
                        <>
                            With <code>onReject</code>
                        </>
                    ),
                    lang: 'yaml',
                    code: 'at: leave\nonReject: plan',
                }}
            />,
        );

        const [wrong, right] = [...container.querySelectorAll('p')];

        expect(wrong).toHaveTextContent('✕Wrong');
        expect(right).toHaveTextContent('✓With onReject');
        expect(right?.querySelector('code')).toHaveTextContent('onReject');
    });
});
