import { composeStories } from '@storybook/react-vite';
import { act, render, screen, within } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { below, docsColor } from '../../test-contrast';
import { stylesheetFor, winner } from '../../lib/docs/cascade';
import { lastObserver, stubIntersectionObserver } from '../../lib/docs/fake-intersection-observer';
import { parseLanes } from '../../lib/docs/lanes-spec';
import { LONGEST_PLAY_MS } from '../../lib/docs/use-scroll-in';
import { Lanes } from './lanes';
import * as stories from './lanes.stories';

const { WithoutCommands } = composeStories(stories);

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
        vi.useRealTimers();
        vi.restoreAllMocks();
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

    it('draws each call and note as a step, in turn, telling a screen reader who calls whom', () => {
        render(<Lanes source={agentRun} />);

        const steps = within(screen.getByRole('list')).getAllByRole('listitem');

        expect(steps.map((step) => step.textContent)).toEqual([
            'You to Your coding agent: Run the factory on "Add a --version flag"',
            'Your coding agent to Loom: loom start --title "Add a --version flag"',
            'Loom to Your coding agent: the stage, its prompt and its routes',
            'Note, Your coding agent: a subagent does the stage',
            'Loom to Your coding agent: r-0001 ended: done',
        ]);
        expect(screen.getByText('Note, Your coding agent:')).toHaveClass('sr-only');
    });

    it('spans a call between its lanes, with its arrow pointing the way it goes', () => {
        render(<Lanes source={agentRun} />);

        const [toAgent, , fromLoom] = within(screen.getByRole('list')).getAllByRole('listitem');
        const label = (step: HTMLElement) => step.firstElementChild as HTMLElement;
        const arrow = (step: HTMLElement) => step.querySelector('svg') as SVGElement;

        // Three lanes: centres at 16.7%, 50% and 83.3%.
        expect(label(toAgent).style.marginLeft).toMatch(/^calc\(16\.66/);
        expect(label(toAgent).style.width).toMatch(/^calc\(33\.33/);
        expect(arrow(toAgent)).toHaveClass('-right-1');
        expect(label(fromLoom).style.marginLeft).toMatch(/^calc\(50%/);
        expect(arrow(fromLoom)).toHaveClass('-left-1', 'rotate-180');
    });

    it("keeps a call's label clear of the lifelines at its ends, which its background would break", () => {
        render(<Lanes source={agentRun} />);

        const [toAgent, , fromLoom] = within(screen.getByRole('list')).getAllByRole('listitem');
        const label = (step: HTMLElement) => step.firstElementChild as HTMLElement;

        // 6px clear of the lifeline at each end: the label's background hides the lifelines it crosses.
        expect(label(toAgent).style.marginLeft).toBe('calc(16.6667% + 6px)');
        expect(label(toAgent).style.width).toBe('calc(33.3333% - 12px)');
        expect(label(fromLoom).style.marginLeft).toBe('calc(50% + 6px)');
        expect(label(fromLoom).style.width).toBe('calc(33.3333% - 12px)');
    });

    it("lines each lane's head up with its lifeline, with no gap between the heads' columns", async () => {
        render(<Lanes source={agentRun} />);

        // The lifelines stand at each column's centre in percent, which a gap between the columns would move off.
        const row = screen.getByText('Loom').closest('.grid') as HTMLElement;

        expect(winner(row, ['column-gap', 'gap'], await stylesheetFor(row))).toBeNull();
    });

    it('draws a note in its lane, in the accent colour', () => {
        render(<Lanes source={agentRun} />);

        const note = screen.getByText('a subagent does the stage');

        expect(note).toHaveClass('border-docs-accent', 'text-docs-accent');
        expect(note.style.gridColumn).toBe('2');
    });

    it('draws a call from a lane to itself as a loop arrow on its lane, with its text beside it', () => {
        render(<Lanes source={'lanes: a=r-0001 | b=r-0002\na -> a: plan, build, then open-pr\nb -> b: waits'} />);

        const [first, last] = screen.getAllByRole('listitem');
        const label = (step: HTMLElement) => step.firstElementChild as HTMLElement;
        const loop = first.lastElementChild as HTMLElement;
        const head = loop.querySelector('svg') as SVGElement;

        // The loop leaves the lane's lifeline, at 25%, and its head points back at it.
        expect(loop).toHaveAttribute('aria-hidden', 'true');
        expect(loop.style.left).toBe('25%');
        expect(head).toHaveClass('rotate-180');
        expect(
            below(3, [
                ['loop', docsColor(loop.className, 'border')],
                ['loop head', docsColor(head.getAttribute('class') ?? '', 'text')],
            ]),
        ).toEqual([]);
        // The text, beside the loop, stops short of the next lifeline, or of the figure's edge.
        expect(label(first).style.textAlign).toBe('left');
        expect(label(first).style.marginLeft).toBe('calc(25% + 28px)');
        expect(label(first).style.width).toBe('calc(50% - 34px)');
        expect(label(last).style.marginLeft).toBe('calc(75% + 28px)');
        expect(label(last).style.width).toBe('calc(25% - 28px)');
        expect(first).toHaveTextContent('r-0001, to itself: plan, build, then open-pr');
    });

    it('marks code in backticks, and keeps its hyphens from breaking', () => {
        render(<Lanes source={'lanes: agent | loom\nagent -> loom: runs `loom next r-0001` again'} />);

        const code = screen.getByText('loom next r\u20110001');

        expect(code.tagName).toBe('CODE');
        expect(code.parentElement).toHaveTextContent('runs loom next r\u20110001 again');
    });

    it('shows a backtick with no partner as it is, and eats no character', () => {
        render(<Lanes source={'lanes: agent | loom\nagent -> loom: `loom next\nloom -> agent: runs `loom next` then `x'} />);

        const [open, partnered] = screen.getAllByRole('listitem');

        expect(open).toHaveTextContent(/: `loom next$/);
        expect(open.querySelector('code')).toBeNull();
        expect(partnered).toHaveTextContent(/: runs loom next then `x$/);
        expect(partnered.querySelector('code')).toHaveTextContent('loom next');
    });

    it("keeps the article's code style off a label's code", async () => {
        render(
            <article className="prose docs-prose">
                <Lanes source={'lanes: agent | loom\nagent -> loom: runs `loom next` again'} />
            </article>,
        );

        const code = screen.getByText('loom next');
        const sheet = await stylesheetFor(document.body);
        // What docs.css's `:not(pre) > code` sets in an article.
        const properties = ['color', 'background-color', 'font-size', 'font-weight', 'border-radius', 'padding-left', 'padding-top'];

        expect(code.tagName).toBe('CODE');
        expect(properties.filter((property) => winner(code, [property], sheet)?.selector.includes('prose'))).toEqual([]);
    });

    it('draws its arrows at 3:1 and its text at 4.5:1 on the light backgrounds', () => {
        render(<Lanes source={'lanes: agent | loom\nagent -> loom: runs `loom next`\nnote loom: waits'} />);

        const [call, note] = within(screen.getByRole('list')).getAllByRole('listitem');
        const line = call.lastElementChild as HTMLElement;
        const head = line.querySelector('svg') as SVGElement;
        const label = call.firstElementChild as HTMLElement;

        const laneHead = screen.getByText('agent').className;

        expect(
            below(3, [
                ['arrow', docsColor(line.className, 'bg')],
                ['arrowhead', docsColor(head.getAttribute('class') ?? '', 'text')],
            ]),
        ).toEqual([]);
        expect(
            below(4.5, [
                ['label', docsColor(label.className, 'text')],
                ['code', docsColor(screen.getByText('loom next').className, 'text')],
                ['note', docsColor((note.firstElementChild as HTMLElement).className, 'text')],
                ['lane head', docsColor(laneHead, 'text'), [docsColor(laneHead, 'bg')]],
            ]),
        ).toEqual([]);
    });

    it('gives each lane head its own key, so lanes with one label draw without a warning', () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        render(<Lanes source={'lanes: a=run | b=run\na -> b: waits'} />);

        expect(screen.getAllByText('run')).toHaveLength(2);
        expect(consoleError).not.toHaveBeenCalled();
    });

    it('draws the same lanes on the server and in the page', async () => {
        const html = renderToString(<Lanes source={agentRun} />);
        const container = document.createElement('div');
        const errors: unknown[] = [];
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        expect(html).toContain('a subagent does the stage');

        container.innerHTML = html;
        document.body.append(container);

        const root = await act(async () =>
            hydrateRoot(container, <Lanes source={agentRun} />, { onRecoverableError: (error) => errors.push(error) }),
        );

        try {
            expect(errors).toEqual([]);
            expect(consoleError).not.toHaveBeenCalled();
            expect(within(container).getByText('r-0001 ended: done')).toBeInTheDocument();
        } finally {
            act(() => root.unmount());
            container.remove();
        }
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

    it('shows each command in the WithoutCommands story in mono, marked with backticks', () => {
        render(<WithoutCommands />);

        const calls = within(screen.getByRole('list')).getAllByRole('listitem').filter((step) => /: loom /.test(step.textContent ?? ''));

        expect(calls.length).toBeGreaterThan(1);
        expect(calls.map((step) => step.querySelector('code')?.textContent ?? 'not code')).toEqual(calls.map((step) => (step.textContent ?? '').replace(/^.*?: /, '').replaceAll('-', '\u2011')));
    });

    it('plays lanes of many steps whole within the longest play', () => {
        vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
        stubIntersectionObserver();

        // 60 calls, 230ms apart, would take 14s.
        const source = ['lanes: agent | loom', ...Array.from({ length: 60 }, (_, n) => `agent -> loom: call ${n + 1}`)].join('\n');

        render(<Lanes source={source} />);
        lastObserver().report({ ratio: 0 });
        lastObserver().report({ ratio: 1 });
        act(() => vi.advanceTimersByTime(16));

        const last = () => screen.getByText('call 60').closest('li')?.firstElementChild as HTMLElement;

        expect(last().style.opacity).toBe('0');

        // Before the longest play is up, and the figure is drawn whole anyway, the last call has played in.
        act(() => vi.advanceTimersByTime(LONGEST_PLAY_MS - 100));

        expect(last().style.opacity).toBe('1');
        expect((last().nextElementSibling as HTMLElement).style.clipPath).toBe('');
    });

    it('draws each border with a style and width of its own, so it shows in a shadow root', async () => {
        const readsTailwindBorderStyle = async (root: Element) => {
            const { rules } = await stylesheetFor(root);

            // Only Tailwind's @property rules set --tw-border-style, and a shadow root does not register them.
            return rules
                .filter((rule) => rule.declarations.some((declaration) => /var\(\s*--tw-border-style\s*\)/.test(declaration.value)))
                .map((rule) => rule.selector);
        };
        const { container, unmount } = render(<Lanes source={'lanes: agent | loom\nagent -> agent: plans\nnote loom: waits\nagent -> loom: next'} />);

        expect(await readsTailwindBorderStyle(container)).toEqual([]);
        unmount();

        const plain = render(<Lanes source={'lanes: agent | loom\nagent -> git: commit'} />);

        expect(plain.container.querySelector('pre')).not.toBeNull();
        expect(await readsTailwindBorderStyle(plain.container)).toEqual([]);
    });

    it('places its lifelines, arrowheads and loop heads from no one-axis translate, so they sit right in a shadow root', async () => {
        const { container } = render(<Lanes source={'lanes: agent | loom\nagent -> loom: next\nloom -> agent: the stage\nagent -> agent: plans'} />);
        const { rules } = await stylesheetFor(container);

        // -translate-y-1/2 sets --tw-translate-y but reads --tw-translate-x, which only an @property rule gives a value,
        // and a shadow root registers none: there its translate is none, and an arrowhead hangs below its arrow.
        expect(
            rules
                .filter((rule) => rule.declarations.some((declaration) => /var\(\s*--tw-translate-[xyz]\s*\)/.test(declaration.value)))
                .map((rule) => rule.selector),
        ).toEqual([]);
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
