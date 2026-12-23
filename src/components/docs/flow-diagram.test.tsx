import { act, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { below, classColours, contrast, textPairs } from '../../lib/docs/colour-contrast';
import { serverThenHydrate } from '../../lib/docs/server-render';
import type { FlowSpec } from '../../lib/docs/flow-spec';
import { lastObserver, stubIntersectionObserver } from '../../lib/docs/fake-intersection-observer';
import { parseFlow } from '../../lib/docs/flow-spec';
import { DIAGRAM_LINE, DIAGRAM_LOOP } from './diagram-parts';
import { FlowCanvas, FlowDiagram } from './flow-diagram';

const gates = [
    'caption: fig. 1 — the flow on this page',
    'start -> plan',
    'plan -> plan-ok',
    'plan-ok [gate]',
    'plan-ok -> build [approve]',
    'plan-ok -> plan [reject, loop]',
    'build -> review',
    'review -> build [fail, loop]',
    'review -> end [pass]',
].join('\n');

const parallel = [
    'caption: fig. 1 — two reviews run at the same time',
    'start -> implement',
    'implement -> reviews',
    'parallel reviews { code-review, security-review }',
    'reviews -> implement [failed or changed, loop]',
    'reviews -> end [default]',
].join('\n');

/** A node's box: the absolutely placed element round its name. */
function node(name: string): HTMLElement {
    return screen.getByText(name, { selector: 'span' }).parentElement as HTMLElement;
}

describe('FlowDiagram', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('draws the flow in a figure with its caption', () => {
        render(<FlowDiagram source={gates} />);

        const figure = screen.getByRole('figure', { name: '[ fig. 1 — the flow on this page ]' });

        expect(within(figure).getByText('[ fig. 1 — the flow on this page ]')).toBeInTheDocument();

        for (const name of ['start', 'plan', 'plan-ok', 'build', 'review', 'end']) {
            expect(within(figure).getByText(name)).toBeInTheDocument();
        }
    });

    it('labels routes in brackets', () => {
        render(<FlowDiagram source={gates} />);

        for (const label of ['[approve]', '[reject]', '[fail]', '[pass]']) {
            expect(screen.getByText(label)).toBeInTheDocument();
        }
    });

    it('draws a gate in the accent colour with its marker, and start and end in ink', () => {
        render(<FlowDiagram source={gates} />);

        expect(node('plan-ok')).toHaveClass('border-docs-accent', 'text-docs-accent');
        expect(node('plan-ok').querySelector('.bg-docs-accent')).not.toBeNull();
        expect(node('start')).toHaveClass('bg-docs-ink', 'text-white');
        expect(node('plan')).toHaveClass('border-docs-ink/25');
    });

    it('draws a command dashed, with a prompt and its note', () => {
        render(
            <FlowDiagram source={'start -> code\ngroup build { code, tests }\ntests [command] "npm test"\ncode -> tests\ntests -> end'} />,
        );

        expect(node('tests')).toHaveClass('border-dashed', 'border-docs-ink/50');
        expect(within(node('tests')).getByText('$')).toBeInTheDocument();
        expect(screen.getByText('npm test')).toBeInTheDocument();
        expect(screen.getByText('build')).toHaveClass('text-slate-500');
    });

    it('draws a loop dashed in indigo, and a route as a hairline', () => {
        const { container } = render(<FlowDiagram source={gates} />);
        const paths = [...container.querySelectorAll('svg > path')];

        // One path a route: two loops back, and five routes on.
        expect(paths).toHaveLength(7);
        expect(paths.filter((p) => p.getAttribute('stroke') === DIAGRAM_LOOP)).toHaveLength(2);
        expect(paths.filter((p) => p.getAttribute('stroke') === DIAGRAM_LINE)).toHaveLength(5);

        for (const loop of paths.filter((p) => p.getAttribute('stroke') === DIAGRAM_LOOP)) {
            expect(loop).toHaveAttribute('stroke-dasharray', '3 3');
            expect(loop.getAttribute('marker-end')).toMatch(/-arrow-loop\)$/);
        }
    });

    it('draws a parallel stage as a dashed box round its branches, side by side', () => {
        render(<FlowDiagram source={parallel} />);

        const label = screen.getByText('reviews');
        const box = label.closest('div') as HTMLElement;

        expect(box).toHaveClass('border-dashed', 'border-docs-ink/35');
        expect(box).toHaveTextContent('reviews parallel');
        // Branches share one row.
        expect(node('code-review').style.top).toBe(node('security-review').style.top);
        expect(node('code-review').style.left).not.toBe(node('security-review').style.left);
    });

    it('takes a spec the host read itself', () => {
        const spec = parseFlow('start -> plan\nplan -> end');

        render(<FlowDiagram spec={spec!} />);

        expect(screen.getByRole('figure', { name: 'A flow diagram' })).toHaveTextContent('plan');
    });

    it('shows a source that does not parse as plain text', () => {
        const source = 'start -> plan\nplan then build';
        const { container } = render(<FlowDiagram source={source} />);

        expect(screen.queryByRole('figure')).toBeNull();
        expect(container.querySelector('pre')?.textContent).toBe(source);
    });

    it('stays still with no replay where it cannot play', () => {
        render(<FlowDiagram source={gates} />);

        expect(screen.queryByRole('button', { name: 'Play the figure again' })).toBeNull();
        expect(node('plan').style.opacity).toBe('1');
    });

    it('offers a replay where it can play', () => {
        stubIntersectionObserver();

        render(<FlowDiagram source={gates} />);
        // Drawn whole until the observer reports; out of view, it waits to play.
        lastObserver().report({ ratio: 0 });

        expect(screen.getByRole('button', { name: 'Play the figure again' })).toBeInTheDocument();
        // Hidden until it plays.
        expect(node('plan').style.opacity).toBe('0');
    });
});

describe('FlowCanvas', () => {
    it('draws a flow whole without a figure', () => {
        const { container } = render(<FlowCanvas spec={parseFlow('start -> plan\nplan -> end')!} />);

        expect(screen.queryByRole('figure')).toBeNull();
        expect(container).toHaveTextContent('startplanend');
    });
});

/** Where each stage is drawn, and each route's line, as text to compare two drawings by. */
function drawing(source: string): string {
    const { container, unmount } = render(<FlowDiagram source={source} />);
    const boxes = [...container.querySelectorAll<HTMLElement>('div[style*="left"]')]
        .map((box) => `${box.firstElementChild?.textContent ?? ''} ${box.style.left} ${box.style.top} ${box.style.width}`)
        .sort();
    const lines = [...container.querySelectorAll('svg > path')]
        .map((path) => `${path.getAttribute('stroke')} ${path.getAttribute('d')}`)
        .sort();

    unmount();

    return [...boxes, ...lines].join('\n');
}

describe('FlowDiagram layout', () => {
    const inOrder = ['start -> plan', 'plan -> review', 'review [gate]', 'review -> end'];

    it('draws a flow the same whatever order its lines name the stages in', () => {
        const drawn = drawing(inOrder.join('\n'));

        // A declaration first, then the routes from the bottom up.
        expect(drawing(['review [gate]', 'start -> plan', 'plan -> review', 'review -> end'].join('\n'))).toBe(drawn);
        expect(drawing(['review -> end', 'plan -> review', 'start -> plan', 'review [gate]'].join('\n'))).toBe(drawn);
        expect(drawing(['group work { plan, review }', ...inOrder].join('\n'))).toBe(
            drawing([...inOrder, 'group work { plan, review }'].join('\n')),
        );
    });

    it('draws a route on as a line down, not as a loop, wherever its target is first named', () => {
        const { container } = render(<FlowDiagram source={['review [gate]', 'start -> plan', 'plan -> review', 'review -> end'].join('\n')} />);

        expect([...container.querySelectorAll('svg > path')].map((path) => path.getAttribute('stroke'))).not.toContain(DIAGRAM_LOOP);
        expect(Number.parseFloat(node('review').style.top)).toBeGreaterThan(Number.parseFloat(node('plan').style.top));
    });

    it('gives each of thirty branches in a row a width, and widens the canvas for them', () => {
        const names = Array.from({ length: 30 }, (_, n) => `b${n}`);

        render(<FlowDiagram source={`start -> p\nparallel p { ${names.join(', ')} }\np -> end`} />);

        for (const name of names) {
            expect(Number.parseFloat(node(name).style.width), name).toBeGreaterThan(0);
            expect(Number.isFinite(Number.parseFloat(node(name).style.left)), name).toBe(true);
        }
    });

    it('gives a group and a parallel stage of one name a key each', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});

        render(<FlowDiagram source={'start -> checks\nparallel checks { lint, unit }\ngroup checks { lint, unit }\nchecks -> end'} />);

        expect(error.mock.calls.map((call) => String(call[0]))).not.toContainEqual(expect.stringContaining('same key'));
        error.mockRestore();
    });

    it('lays a flow out once, not again for each frame of its scroll-in', () => {
        const flow = parseFlow(gates)!;
        let reads = 0;
        // Counts each read of the flow's stages: laying it out reads them.
        const counted: FlowSpec = {
            ...flow,
            get nodes() {
                reads += 1;

                return flow.nodes;
            },
        };
        const { rerender } = render(<FlowCanvas spec={counted} time={0} />);

        reads = 0;

        for (const time of [100, 200, 300]) {
            rerender(<FlowCanvas spec={counted} time={time} />);
        }

        expect(reads).toBe(0);
    });
});

describe('FlowDiagram on a flow it cannot draw', () => {
    it.each([
        ['a parallel stage inside itself', 'start -> p\nparallel p { p }\np -> end'],
        ['nested parallel stages', 'start -> outer\nparallel outer { inner }\nparallel inner { x, y }\nouter -> end'],
        ['an empty parallel stage', 'start -> p\nparallel p { }\np -> end'],
        ['members that are no names', 'start -> plan\ngroup g { "x", a b }'],
    ])('shows %s as written, and why, without throwing', (_, source) => {
        const { container } = render(<FlowDiagram source={source} />);

        expect(container.querySelector('pre')?.textContent).toBe(source);
        expect(screen.getByText(/^This flow cannot be drawn: /)).toBeInTheDocument();
    });

    it('says which line fits no statement', () => {
        render(<FlowDiagram source={'start -> build\nbuild => review'} />);

        expect(screen.getByText('This flow cannot be drawn: This line fits no statement: build => review.')).toBeInTheDocument();
    });

    it("says why a host's flow cannot be drawn, without throwing", () => {
        const broken: FlowSpec = {
            caption: null,
            nodes: [{ id: 'plan', kind: 'agent', terminal: false }],
            edges: [{ from: 'plan', to: 'nowhere', loop: false }],
            groups: [],
        };

        render(<FlowDiagram spec={broken} />);

        expect(screen.queryByRole('figure')).toBeNull();
        expect(screen.getByText(/nowhere, which is not a stage/)).toBeInTheDocument();

        render(<FlowCanvas spec={{ ...broken, nodes: [] }} />);

        expect(screen.getByText(/The flow has no stages/)).toBeInTheDocument();
    });
});

describe('FlowDiagram for a screen reader', () => {
    it('hides the drawing and reads the flow as text: each stage with its kind, and each route', () => {
        render(<FlowDiagram source={gates} />);

        const figure = screen.getByRole('figure', { name: '[ fig. 1 — the flow on this page ]' });
        const items = (name: string) =>
            within(within(figure).getByRole('list', { name })).getAllByRole('listitem').map((item) => item.textContent);

        expect(items('Stages')).toEqual([
            'start, where the flow begins',
            'plan, a stage',
            'plan-ok, a gate',
            'build, a stage',
            'review, a stage',
            'end, where the flow ends',
        ]);
        expect(items('Routes')).toEqual([
            'start to plan',
            'plan to plan-ok',
            'plan-ok to build, approve',
            'plan-ok back to plan, reject, a loop',
            'build to review',
            'review back to build, fail, a loop',
            'review to end, pass',
        ]);
        expect(node('plan').closest('[aria-hidden="true"]')).not.toBeNull();
    });

    it('reads a parallel stage and its branches, and a command with its note', () => {
        render(<FlowDiagram source={`${parallel}\ncode-review [command] "npm run review"`} />);

        const items = (name: string) =>
            within(screen.getByRole('list', { name })).getAllByRole('listitem').map((item) => item.textContent);

        expect(items('Groups')).toEqual(['reviews, a parallel stage: code-review, security-review run at the same time']);
        expect(items('Stages')).toContain('code-review, a command, npm run review, a branch of reviews');
    });
});

describe('FlowDiagram colours', () => {
    it('keeps its text at 4.5:1 on the figure, a group and white, and a note at 4.5:1 on a command the dot reaches', () => {
        render(<FlowDiagram source={'start -> code\ngroup build { code, tests }\ntests [command] "npm test"\ncode -> tests\ntests -> end'} />);

        const drawingOf = node('code').parentElement as HTMLElement;
        const pairs = textPairs(drawingOf, ['docs-surface', 'white']).filter(
            // Start and end are white on ink; a gate's text is the accent.
            (pair) => !/^(start|end)/.test(pair.name),
        );
        const reached = classColours('bg-sky-50', 'bg')[0]!.colour;
        const onReached = textPairs(node('tests'), ['white'])
            .map((pair) => ({ ...pair, ratio: contrast(pair.colour, reached) }))
            .filter((pair) => pair.ratio < 4.5)
            .map((pair) => `${pair.name}: ${pair.ratio.toFixed(2)}`);

        expect(pairs.length).toBeGreaterThan(5);
        expect(below(4.5, pairs)).toEqual([]);
        expect(onReached).toEqual([]);
    });
});

describe('FlowDiagram on the server', () => {
    it('renders on the server and hydrates without a mismatch', async () => {
        const { errors, recovered, container, root } = await serverThenHydrate(<FlowDiagram source={gates} />);

        expect(errors).toEqual([]);
        expect(recovered).toEqual([]);
        expect(container).toHaveTextContent('plan-ok');
        act(() => root.unmount());
        container.remove();
    });
});
