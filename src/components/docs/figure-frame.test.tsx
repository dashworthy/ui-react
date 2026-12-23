import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FigureFrame } from './figure-frame';

describe('FigureFrame', () => {
    it('is named by its caption when it has one', () => {
        render(
            <FigureFrame caption="a flow, from start to end" label="A flow diagram">
                <p>The figure</p>
            </FigureFrame>,
        );

        const figure = screen.getByRole('figure', { name: '[ fig. a flow, from start to end ]' });
        const caption = screen.getByText('[ fig. a flow, from start to end ]');

        expect(figure).not.toHaveAttribute('aria-label');
        expect(figure).toHaveAttribute('aria-labelledby', caption.id);
        expect(caption.tagName).toBe('FIGCAPTION');
    });

    it('is named by its label without a caption', () => {
        render(
            <FigureFrame caption={null} label="A flow diagram">
                <p>The figure</p>
            </FigureFrame>,
        );

        const figure = screen.getByRole('figure', { name: 'A flow diagram' });

        expect(figure).not.toHaveAttribute('aria-labelledby');
    });

    it('puts fig. in front of a caption once, whatever its case', () => {
        render(
            <>
                <FigureFrame caption="Fig. 2 — the run" label="A">
                    <p>A</p>
                </FigureFrame>
                <FigureFrame caption="FIG 3: the gate" label="B">
                    <p>B</p>
                </FigureFrame>
                <FigureFrame caption="fig. 4 — the lanes" label="C">
                    <p>C</p>
                </FigureFrame>
                <FigureFrame caption="figures of a run" label="D">
                    <p>D</p>
                </FigureFrame>
            </>,
        );

        expect(screen.getAllByRole('figure').map((figure) => figure.querySelector('figcaption')?.textContent)).toEqual([
            '[ Fig. 2 — the run ]',
            '[ FIG 3: the gate ]',
            '[ fig. 4 — the lanes ]',
            '[ fig. figures of a run ]',
        ]);
    });

    it('takes a caption that starts with Figure as it is', () => {
        render(
            <>
                <FigureFrame caption="Figure 2 — the run" label="A">
                    <p>A</p>
                </FigureFrame>
                <FigureFrame caption="FIGURE 3: the gate" label="B">
                    <p>B</p>
                </FigureFrame>
            </>,
        );

        expect(screen.getAllByRole('figure').map((figure) => figure.querySelector('figcaption')?.textContent)).toEqual([
            '[ Figure 2 — the run ]',
            '[ FIGURE 3: the gate ]',
        ]);
    });

    it('draws the replay control above what the figure holds, such as a terminal bar', () => {
        render(
            <FigureFrame caption={null} label="A flow" onReplay={() => {}}>
                <p>x</p>
            </FigureFrame>,
        );

        // The control and a terminal's bar are both positioned; with no z-index, the bar, later in the tree, paints over it.
        expect(screen.getByRole('button', { name: 'Play the figure again' }).className).toMatch(/(?:^|\s)z-(?:\d+|\[\d+\])(?:\s|$)/);
    });
});
