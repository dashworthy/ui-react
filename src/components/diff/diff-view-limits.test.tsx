import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DiffView } from './diff-view';

// Every search here may take no steps, so a small diff shows what a huge one would.
vi.mock('../../lib/diff/line-diff', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../lib/diff/line-diff')>();

    return {
        ...actual,
        diffLines: (oldText: string, newText: string) => actual.diffLines(oldText, newText, { maxSteps: 0 }),
        markChangedWords: (lines: Parameters<typeof actual.markChangedWords>[0]) => actual.markChangedWords(lines, { maxSteps: 0 }),
    };
});

describe('DiffView past its limits', () => {
    it('says when the diff is approximate, and when changed lines are marked whole, and still shows each change', () => {
        render(<DiffView oldText={'run: npm test\nname: build\nretries: 1\n'} newText={'run: npm lint\nname: build\nretries: 2\n'} oldLabel="v1" newLabel="v2" />);

        expect(screen.getByText(/^This diff is approximate: the texts were too far apart to compare exactly in time/)).toBeVisible();
        expect(screen.getByText('Some changed lines are marked whole: marking their changed words would take too long.')).toBeVisible();
        expect(screen.getByText('name: build')).toBeVisible();
        expect(document.querySelectorAll('ins, del')).toHaveLength(0);
    });

    it('says so in the words its labels give', () => {
        render(
            <DiffView
                oldText={'run: npm test\nname: build\n'}
                newText={'run: npm lint\nname: build\n'}
                oldLabel="v1"
                newLabel="v2"
                labels={{ approximate: 'Ce diff est approché.', wordsApproximate: 'Certaines lignes modifiées sont marquées entières.' }}
            />,
        );

        expect(screen.getByText('Ce diff est approché.')).toBeVisible();
        expect(screen.getByText('Certaines lignes modifiées sont marquées entières.')).toBeVisible();
    });
});
