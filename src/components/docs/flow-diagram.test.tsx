import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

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
