import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';

import { below } from '../../test-contrast';
import type { ContrastPair } from '../../test-contrast';
import { ArrowMarkers, Connector, DIAGRAM_LINE, DIAGRAM_LOOP, nodeClasses, NodeMark } from './diagram-parts';

function path(element: ReactElement): SVGPathElement {
    const { container } = render(<svg>{element}</svg>);

    return container.querySelector('path') as SVGPathElement;
}

describe('Connector', () => {
    it('draws a route as a hairline that ends in an arrow', () => {
        const line = path(<Connector d="M0 0 V10" prefix="f" />);

        expect(line).toHaveAttribute('stroke', DIAGRAM_LINE);
        expect(line).not.toHaveAttribute('stroke-dasharray');
        expect(line).toHaveAttribute('marker-end', 'url(#f-arrow)');
    });

    it('draws a loop dashed, with its own arrow', () => {
        const loop = path(<Connector d="M0 0 V10" prefix="f" loop />);

        expect(loop).toHaveAttribute('stroke', DIAGRAM_LOOP);
        expect(loop).toHaveAttribute('stroke-dasharray', '3 3');
        expect(loop).toHaveAttribute('marker-end', 'url(#f-arrow-loop)');
    });

    it('draws a route in along its length, with no arrow until it is drawn', () => {
        const line = path(<Connector d="M0 0 V10" prefix="f" drawn={0.25} />);

        expect(line).toHaveAttribute('pathLength', '1');
        expect(line).toHaveAttribute('stroke-dashoffset', '0.75');
        expect(line).not.toHaveAttribute('marker-end');
    });

    it('fades a loop in, as its dashes would hide a stroke being drawn', () => {
        const loop = path(<Connector d="M0 0 V10" prefix="f" loop drawn={0.5} />);

        expect(loop).toHaveAttribute('opacity', '0.5');
        expect(loop).toHaveAttribute('stroke-dasharray', '3 3');
        expect(loop).not.toHaveAttribute('pathLength');
    });
});

describe('ArrowMarkers', () => {
    it('makes a route arrow and a loop arrow, named by the prefix', () => {
        const { container } = render(
            <svg>
                <ArrowMarkers prefix="f" />
            </svg>,
        );

        expect([...container.querySelectorAll('marker')].map((m) => m.id)).toEqual(['f-arrow', 'f-arrow-loop']);
    });
});

describe('nodeClasses', () => {
    it('draws each kind of node', () => {
        expect(nodeClasses('agent')).toContain('border-docs-ink/25');
        expect(nodeClasses('gate')).toContain('border-docs-accent');
        expect(nodeClasses('command')).toContain('border-dashed');
        expect(nodeClasses('end')).toContain('bg-docs-ink');
    });

    it('gives a command its own background in place of white', () => {
        expect(nodeClasses('command')).not.toContain('bg-white');
        expect(nodeClasses('command')).toContain('bg-docs-surface');
    });
});

describe('NodeMark', () => {
    it('marks a gate with a square and a command with a prompt', () => {
        expect(render(<NodeMark kind="gate" />).container.firstElementChild).toHaveClass('bg-docs-accent');
        expect(render(<NodeMark kind="command" />).container).toHaveTextContent('$');
        expect(render(<NodeMark kind="agent" />).container).toBeEmptyDOMElement();
    });
});

describe('the connector colours', () => {
    it('draw each route and loop at 3:1 on the figure, a group and white, as WCAG asks of a graphic that carries meaning', () => {
        // Hex colours, as test-contrast names them: `[#rrggbb]`.
        const pairs: ContrastPair[] = [
            ['route', `[${DIAGRAM_LINE}]`, ['docs-surface', 'docs-page', 'white']],
            ['loop', `[${DIAGRAM_LOOP}]`, ['docs-surface', 'docs-page', 'white']],
        ];

        expect(below(3, pairs)).toEqual([]);
    });
});
