import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resetStored } from '../../lib/docs/stored';
import { OnThisPage } from './on-this-page';
import type { TocEntry } from './on-this-page';
import { progressKey, StepHeading, TutorialProvider, useProgress } from './tutorial';

const KEY = progressKey('0.x', 'getting-started');

const toc: TocEntry[] = [
    { id: 'install-loom', title: 'Install Loom', level: 2 },
    { id: '1-write-the-flow', title: '1. Write the flow', level: 2, step: 1 },
    { id: '2-write-the-workers', title: '2. Write the workers', level: 2, step: 2 },
    { id: 'next-steps', title: 'Next steps', level: 2 },
];

/** A tutorial page's steps and rail, as a docs page puts them together. */
function Tutorial() {
    const [done] = useProgress(KEY);

    return (
        <TutorialProvider storageKey={KEY}>
            <StepHeading id="1-write-the-flow" number={1} total={2}>
                Write the flow
            </StepHeading>
            <StepHeading id="2-write-the-workers" number={2} total={2}>
                Write the workers
            </StepHeading>
            <OnThisPage toc={toc} done={done} />
        </TutorialProvider>
    );
}

beforeEach(() => {
    window.localStorage.clear();
    resetStored();
});

afterEach(() => {
    resetStored();
    window.localStorage.clear();
});

const rail = () => screen.getByRole('navigation', { name: 'On this page' });
const entry = (id: string) => rail().querySelector<HTMLAnchorElement>(`a[href="#${id}"]`)!;

describe('OnThisPage', () => {
    it('links each heading, with an h3 set in under its h2', () => {
        render(
            <OnThisPage
                toc={[
                    { id: 'add-a-gate-to-a-stage', title: 'Add a gate to a stage', level: 2 },
                    { id: 'show-the-values', title: 'Show the values and files to check', level: 3 },
                ]}
            />,
        );

        expect(within(rail()).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
            '#add-a-gate-to-a-stage',
            '#show-the-values',
        ]);
        expect(entry('add-a-gate-to-a-stage').parentElement).not.toHaveClass('pl-3');
        expect(entry('show-the-values').parentElement).toHaveClass('pl-3');
    });

    it('draws nothing for a page without headings', () => {
        const { container } = render(<OnThisPage toc={[]} />);

        expect(container).toBeEmptyDOMElement();
    });

    it('marks the last heading scrolled past the top as the one in view', () => {
        const tops: Record<string, number> = { a: -400, b: 80, c: 600 };

        for (const id of Object.keys(tops)) {
            const heading = document.createElement('h2');

            heading.id = id;
            heading.getBoundingClientRect = () => ({ top: tops[id] }) as DOMRect;
            document.body.append(heading);
        }

        render(
            <OnThisPage
                toc={[
                    { id: 'a', title: 'A', level: 2 },
                    { id: 'b', title: 'B', level: 2 },
                    { id: 'c', title: 'C', level: 2 },
                ]}
            />,
        );

        expect(entry('b')).toHaveAttribute('aria-current', 'location');
        expect(entry('a')).not.toHaveAttribute('aria-current');

        tops.c = 100;
        act(() => window.dispatchEvent(new Event('scroll')));

        expect(entry('c')).toHaveAttribute('aria-current', 'location');
        expect(entry('b')).not.toHaveAttribute('aria-current');

        for (const id of Object.keys(tops)) {
            document.getElementById(id)?.remove();
        }
    });
});

describe('the tutorial rail', () => {
    it('marks a step done and shows it in the rail', () => {
        render(<Tutorial />);

        expect(rail()).toHaveTextContent('0 of 2 steps done');
        // Each step shows its number, and its title without it.
        expect(entry('1-write-the-flow')).toHaveTextContent('1Write the flow');

        act(() => screen.getByRole('button', { name: 'Mark as done, step 1' }).click());

        expect(rail()).toHaveTextContent('1 of 2 steps done');
        expect(within(rail()).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
        // The rail shows a check for the step, and the step's title without its number.
        expect(entry('1-write-the-flow').textContent).toBe('Write the flow');
        expect(entry('1-write-the-flow').querySelector('[aria-label="Done"]')).not.toBeNull();
        expect(entry('2-write-the-workers').querySelector('[aria-label="Done"]')).toBeNull();
    });

    it('shows no button and no bar outside a tutorial', () => {
        render(
            <>
                <StepHeading id="a" number={1} total={1}>
                    A
                </StepHeading>
                <OnThisPage toc={toc} />
            </>,
        );

        expect(screen.queryAllByRole('button')).toHaveLength(0);
        expect(screen.queryByRole('progressbar')).toBeNull();
        expect(entry('1-write-the-flow').textContent).toBe('1. Write the flow');
    });
});
