import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { lastObserver, stubIntersectionObserver } from '../../lib/docs/fake-intersection-observer';
import { parseLanes } from '../../lib/docs/lanes-spec';
import { Lanes } from './lanes';

const agentRun = [
    'caption: fig. 1 — your coding agent drives the run, one stage at a time',
    'lanes: you=You | agent=Your coding agent | loom=Loom',
    'you -> agent: Run the factory on "Add a --version flag"',
    'agent -> loom: loom start --title "Add a --version flag"',
    'loom -> agent: the stage, its prompt and its routes',
    'note agent: a subagent does the stage',
    'loom -> agent: r-0001 ended: done',
].join('\n');

describe('Lanes', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('draws a column head for each lane in a figure with its caption', () => {
        render(<Lanes source={agentRun} />);

        // A figure with a caption is named by it.
        const figure = screen.getByRole('figure', {
            name: '[ fig. 1 — your coding agent drives the run, one stage at a time ]',
        });

        for (const lane of ['You', 'Your coding agent', 'Loom']) {
            expect(within(figure).getByText(lane)).toHaveClass('bg-docs-ink', 'text-white');
        }
    });

    it('draws each call and note as a step, in turn', () => {
        render(<Lanes source={agentRun} />);

        const steps = within(screen.getByRole('list')).getAllByRole('listitem');

        expect(steps.map((step) => step.textContent)).toEqual([
            'Run the factory on "Add a --version flag"',
            'loom start --title "Add a --version flag"',
            'the stage, its prompt and its routes',
            'a subagent does the stage',
            'r-0001 ended: done',
        ]);
    });

    it('spans a call between its lanes, with its arrow pointing the way it goes', () => {
        render(<Lanes source={agentRun} />);

        const [toAgent, , fromLoom] = within(screen.getByRole('list')).getAllByRole('listitem');
        const label = (step: HTMLElement) => step.firstElementChild as HTMLElement;
        const arrow = (step: HTMLElement) => step.querySelector('svg') as SVGElement;

        // Three lanes: centres at 16.7%, 50% and 83.3%.
        expect(label(toAgent).style.marginLeft).toMatch(/^16\.66/);
        expect(label(toAgent).style.width).toMatch(/^33\.33/);
        expect(arrow(toAgent)).toHaveClass('-right-1');
        expect(label(fromLoom).style.marginLeft).toBe('50%');
        expect(arrow(fromLoom)).toHaveClass('-left-1', 'rotate-180');
    });

    it('draws a note in its lane, in the accent colour', () => {
        render(<Lanes source={agentRun} />);

        const note = screen.getByText('a subagent does the stage');

        expect(note).toHaveClass('border-docs-accent', 'text-docs-accent');
        expect(note.style.gridColumn).toBe('2');
    });

    it('draws a call from a lane to itself as text beside its lane, with no arrow', () => {
        render(<Lanes source={'lanes: a=r-0001 | b=r-0002\na -> a: plan, build, then open-pr'} />);

        const step = screen.getByRole('listitem');

        expect(step.querySelector('svg')).toBeNull();
        expect((step.firstElementChild as HTMLElement).style.textAlign).toBe('left');
    });

    it('marks code in backticks, and keeps its hyphens from breaking', () => {
        render(<Lanes source={'lanes: agent | loom\nagent -> loom: runs `loom next r-0001` again'} />);

        const code = screen.getByText('loom next r\u20110001');

        expect(code.tagName).toBe('CODE');
        expect(code.parentElement).toHaveTextContent('runs loom next r\u20110001 again');
    });

    it('shows a whole label in mono when it starts with one of the commands', () => {
        const source = 'lanes: agent | loom\nagent -> loom: loom next r-0001 --json\nloom -> agent: loomed';

        const { unmount } = render(<Lanes source={source} />);

        expect(screen.queryByText('loom next r\u20110001 \u2011\u2011json', { selector: 'code' })).toBeNull();
        unmount();

        render(<Lanes source={source} commands={['loom']} />);

        expect(screen.getByText('loom next r\u20110001 \u2011\u2011json', { selector: 'code' })).toBeInTheDocument();
        // A word that only starts with a command's name is not a command.
        expect(screen.getByText('loomed').tagName).toBe('DIV');
    });

    it('takes a spec the host read itself', () => {
        render(<Lanes spec={parseLanes('lanes: agent | loom\nagent -> loom: next')!} />);

        expect(screen.getByRole('figure', { name: 'Who does what, in turn' })).toHaveTextContent('next');
    });

    it('shows a source that does not parse as plain text', () => {
        const source = 'lanes: agent | loom\nagent -> git: commit';
        const { container } = render(<Lanes source={source} />);

        expect(screen.queryByRole('figure')).toBeNull();
        expect(container.querySelector('pre')?.textContent).toBe(source);
    });

    it('stays still with no replay where it cannot play', () => {
        render(<Lanes source={agentRun} />);

        expect(screen.queryByRole('button', { name: 'Play the figure again' })).toBeNull();
        expect((screen.getAllByRole('listitem')[0].firstElementChild as HTMLElement).style.opacity).toBe('1');
    });

    it('offers a replay where it can play', () => {
        stubIntersectionObserver();

        render(<Lanes source={agentRun} />);

        const first = () => (screen.getAllByRole('listitem')[0].firstElementChild as HTMLElement).style.opacity;

        expect(screen.getByRole('button', { name: 'Play the figure again' })).toBeInTheDocument();
        // Drawn whole until the observer finds it out of view, then hidden until it plays.
        expect(first()).toBe('1');

        lastObserver().report({ ratio: 0 });

        expect(first()).toBe('0');
    });
});
