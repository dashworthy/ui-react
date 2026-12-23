import { act, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { below, classColours, contrast, textPairs } from '../../lib/docs/colour-contrast';
import { serverThenHydrate } from '../../lib/docs/server-render';
import type { FlowSpec } from '../../lib/docs/flow-spec';
import { lastObserver, stubIntersectionObserver } from '../../lib/docs/fake-intersection-observer';
import { parseFlow } from '../../lib/docs/flow-spec';
import { DIAGRAM_LINE, DIAGRAM_LOOP } from './diagram-parts';
import { FlowCanvas, FlowDiagram } from './flow-diagram';
import * as stories from './flow-diagram.stories';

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

/** A box in a flow's canvas, in px, and what it is. */
type Box = { left: number; top: number; right: number; bottom: number; what: string };

/** How far apart two boxes are, in px: below 0 where they overlap. */
function apart(a: Box, b: Box): number {
    return Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
}

/** A label line's height: 10.5px mono at the page's 1.5 leading. */
const LABEL_H = 16;

/**
 * A flow drawn in a figure 600px wide round its 300px canvas, as in the
 * stories: each route label's box, and the boxes it must keep clear of, so
 * that it reads as its own and is not taken for part of what it is near.
 */
function labelSurroundings(source: string) {
    const rect = (left: number, right: number) =>
        ({ left, right, x: left, width: right - left, top: 0, bottom: 800, y: 0, height: 800, toJSON: () => ({}) }) as DOMRect;
    const measure = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: HTMLElement) {
            return this.tagName === 'FIGURE' ? rect(0, 600) : rect(150, 450);
        });
    const spec = parseFlow(source)!;
    const { container, unmount } = render(<FlowDiagram source={source} />);
    const canvas = container.querySelector<HTMLElement>('[aria-hidden="true"]')!;
    const px = (value: string) => Number.parseFloat(value) || 0;
    const routeName = (n: number) => `${spec.edges[n]!.from} -> ${spec.edges[n]!.to}`;
    const others: Box[] = [];
    const lines: Box[][] = [];

    for (const box of canvas.querySelectorAll<HTMLElement>(':scope > div')) {
        const left = px(box.style.left);
        const top = px(box.style.top);
        const right = left + px(box.style.width);
        const bottom = top + px(box.style.height);
        const name = box.firstElementChild?.textContent ?? '';

        if (box.className.includes('bg-white/50')) {
            others.push(
                { left, right: left, top, bottom, what: `${name}'s left border` },
                { left: right, right, top, bottom, what: `${name}'s right border` },
                { left, right, top, bottom: top, what: `${name}'s top border` },
                { left, right, top: bottom, bottom, what: `${name}'s bottom border` },
                { left: left + 9, right: left + 9 + name.length * 6.3, top: top + 7, bottom: top + 7 + LABEL_H, what: `${name}'s name` },
            );
        } else {
            others.push({ left, right, top, bottom, what: `stage ${name}` });
        }
    }

    [...canvas.querySelectorAll('svg > path')].forEach((path, n) => {
        const points = [...(path.getAttribute('d') ?? '').matchAll(/([MHV])(-?[\d.]+)(?: (-?[\d.]+))?/g)].reduce<{ x: number; y: number }[]>(
            (list, [, command, a, b]) => {
                const last = list.at(-1) ?? { x: 0, y: 0 };

                return [...list, command === 'M' ? { x: Number(a), y: Number(b) } : command === 'H' ? { x: Number(a), y: last.y } : { x: last.x, y: Number(a) }];
            },
            [],
        );
        const [from, to] = points.slice(-2) as [{ x: number; y: number }, { x: number; y: number }];
        const dx = Math.sign(to.x - from.x);
        const dy = Math.sign(to.y - from.y);
        // The arrowhead: 6px long, its tip 0.75px past the line's end, 6px across.
        const ends = [to.x - 5.25 * dx, to.x + 0.75 * dx, to.y - 5.25 * dy, to.y + 0.75 * dy];

        others.push({
            left: Math.min(ends[0]!, ends[1]!) - (dx === 0 ? 3 : 0),
            right: Math.max(ends[0]!, ends[1]!) + (dx === 0 ? 3 : 0),
            top: Math.min(ends[2]!, ends[3]!) - (dy === 0 ? 3 : 0),
            bottom: Math.max(ends[2]!, ends[3]!) + (dy === 0 ? 3 : 0),
            what: `the arrowhead of ${routeName(n)}`,
        });
        lines[n] = points.slice(1).map((point, k) => ({
            left: Math.min(point.x, points[k]!.x),
            right: Math.max(point.x, points[k]!.x),
            top: Math.min(point.y, points[k]!.y),
            bottom: Math.max(point.y, points[k]!.y),
            what: `the line of ${routeName(n)}`,
        }));
    });

    const routes = spec.edges.flatMap((edge, n) => (edge.label ? [n] : []));
    const labels = [...canvas.querySelectorAll<HTMLElement>(':scope > span')].map((span, k) => {
        const text = span.textContent ?? '';
        const width = text.length * 6.3 + 8;
        const [tx = 0, ty = 0] = (span.style.translate || '-50% -50%').split(' ').map((part) => px(part) / 100);
        const left = px(span.style.left) + tx * width;
        const top = px(span.style.top) + ty * LABEL_H;

        return {
            box: { left, top, right: left + width, bottom: top + LABEL_H, what: `the label ${text}` },
            route: routes[k]!,
            wraps: span.style.whiteSpace === 'normal',
        };
    });

    unmount();
    measure.mockRestore();

    return { labels, others, lines };
}

describe('FlowDiagram route labels', () => {
    const withLabels = Object.entries(stories).flatMap(([name, story]) => {
        const source = (story as { args?: { source?: string } }).args?.source;

        return source !== undefined && parseFlow(source)?.edges.some((edge) => edge.label) ? [[name, source] as const] : [];
    });

    it('draws each story with labels', () => {
        expect(withLabels.map(([name]) => name)).toEqual(
            expect.arrayContaining(['Loop', 'GateAndLoops', 'Parallel', 'ParallelWithCommands']),
        );
    });

    it('keeps 6px clear round each label: of stages, group borders and names, arrowheads, other routes and other labels', () => {
        const crowded: string[] = [];

        for (const [name, source] of withLabels) {
            const { labels, others, lines } = labelSurroundings(source);

            for (const label of labels) {
                const near = [
                    ...others,
                    ...lines.flatMap((route, n) => (n === label.route ? [] : route)),
                    ...labels.filter((other) => other !== label).map((other) => other.box),
                ];

                if (label.wraps) {
                    crowded.push(`${name}: ${label.box.what} wraps`);
                }

                for (const box of near) {
                    const gap = apart(label.box, box);

                    if (gap < 6) {
                        crowded.push(`${name}: ${label.box.what} is ${gap.toFixed(1)}px from ${box.what}`);
                    }
                }

                if (label.box.left < 4 - 150 || label.box.right > 600 - 4 - 150) {
                    crowded.push(`${name}: ${label.box.what} leaves the figure`);
                }
            }
        }

        expect(crowded).toEqual([]);
    });
});
