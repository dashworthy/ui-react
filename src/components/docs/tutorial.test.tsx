import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resetStored } from '../../lib/docs/stored';
import {
    PageFooter,
    progressKey,
    ProgressBar,
    StepHeading,
    TutorialIntro,
    TutorialProvider,
    useProgress,
} from './tutorial';

const KEY = progressKey('0.x', 'getting-started');

/** A tutorial page's steps and its bar of steps done, as a docs page puts them together. */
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
            <ProgressBar done={done.length} total={2} />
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

/** The steps' "Mark as done" buttons. */
const marks = () => screen.queryAllByRole('button');

describe('the tutorial frame', () => {
    it('heads each step with its place, keeping the heading id', () => {
        const { container } = render(<Tutorial />);

        expect(container.querySelector('h2#1-write-the-flow')?.textContent).toBe('Write the flow');
        expect(container).toHaveTextContent('Step 1 of 2');
        expect(container).toHaveTextContent('Step 2 of 2');
    });

    it('draws a step heading from React content', () => {
        render(
            <StepHeading id="3-check-the-flow" number={3} total={5}>
                Check the flow with <code>loom validate</code>
            </StepHeading>,
        );

        const heading = screen.getByRole('heading', { level: 2 });

        expect(heading).toHaveAttribute('id', '3-check-the-flow');
        expect(heading.querySelector('code')).toHaveTextContent('loom validate');
    });

    it('marks a step done, keeps it, and the bar follows', () => {
        render(<Tutorial />);

        expect(screen.getByText('0 of 2 steps done')).toBeInTheDocument();

        act(() => marks()[0]!.click());

        expect(marks()[0]).toHaveAttribute('aria-pressed', 'true');
        expect(marks()[0]).toHaveTextContent('Done');
        expect(JSON.parse(window.localStorage.getItem(KEY)!)).toEqual(['1-write-the-flow']);
        expect(screen.getByText('1 of 2 steps done')).toBeInTheDocument();
        expect(screen.getByRole('progressbar', { name: 'Steps done' })).toHaveAttribute(
            'aria-valuenow',
            '1',
        );

        act(() => marks()[0]!.click());

        expect(marks()[0]).toHaveAttribute('aria-pressed', 'false');
        expect(marks()[0]).toHaveTextContent('Mark as done');
        expect(JSON.parse(window.localStorage.getItem(KEY)!)).toEqual([]);
    });

    it('reads the steps done on an earlier visit', () => {
        window.localStorage.setItem(KEY, JSON.stringify(['2-write-the-workers']));

        render(<Tutorial />);

        expect(marks().map((button) => button.getAttribute('aria-pressed'))).toEqual([
            'false',
            'true',
        ]);
        expect(screen.getByText('1 of 2 steps done')).toBeInTheDocument();
    });

    it('shows no button outside a tutorial', () => {
        render(
            <StepHeading id="a" number={1} total={1}>
                A
            </StepHeading>,
        );

        expect(marks()).toHaveLength(0);
        expect(screen.getByText('Step 1 of 1')).toBeInTheDocument();
    });
});

describe('ProgressBar', () => {
    it('fills the share of steps done, and never past the end', () => {
        const { rerender } = render(<ProgressBar done={2} total={5} />);
        const fill = () => screen.getByRole('progressbar').firstElementChild as HTMLElement;

        expect(fill().style.width).toBe('40%');
        expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '5');

        rerender(<ProgressBar done={7} total={5} />);
        expect(fill().style.width).toBe('100%');

        rerender(<ProgressBar done={0} total={0} />);
        expect(fill().style.width).toBe('0%');
    });
});

describe('TutorialIntro', () => {
    it('lists what the reader needs and what they make, as React content', () => {
        render(
            <TutorialIntro
                needs={['Node.js 24.15 or later', 'git', <>A coding agent, such as <code>claude</code></>]}
                makes={<>A flow that plans a change.</>}
            />,
        );

        expect(screen.getByText('You need')).toBeInTheDocument();
        expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
            'Node.js 24.15 or later',
            'git',
            'A coding agent, such as claude',
        ]);
        expect(screen.getByText('claude').tagName).toBe('CODE');
        expect(screen.getByText('You will make')).toBeInTheDocument();
        expect(screen.getByText('A flow that plans a change.')).toBeInTheDocument();
    });

    it('spans both columns with only what the reader makes', () => {
        render(<TutorialIntro makes="A flow that plans a change." />);

        expect(screen.queryByText('You need')).toBeNull();
        expect(screen.getByText('You will make').parentElement).toHaveClass('sm:col-span-2');
    });

    it('draws nothing with neither', () => {
        const { container } = render(<TutorialIntro needs={[]} makes={null} />);

        expect(container).toBeEmptyDOMElement();
    });
});

describe('PageFooter', () => {
    it('links to report a problem and to edit the page', () => {
        render(
            <PageFooter
                editUrl="https://github.com/workflowable/loom/edit/0.x/docs/gates.md"
                issueUrl="https://github.com/workflowable/loom/issues/new"
            />,
        );

        expect(
            screen.getByRole('link', { name: 'Something wrong or missing? Report it' }),
        ).toHaveAttribute('href', 'https://github.com/workflowable/loom/issues/new');
        expect(screen.getByRole('link', { name: 'Edit this page' })).toHaveAttribute(
            'href',
            'https://github.com/workflowable/loom/edit/0.x/docs/gates.md',
        );
    });

    it('shows only the links it has, and nothing without either', () => {
        const { container, rerender } = render(<PageFooter editUrl="/edit" />);

        expect(screen.getAllByRole('link')).toHaveLength(1);

        rerender(<PageFooter />);
        expect(container).toBeEmptyDOMElement();
    });
});
