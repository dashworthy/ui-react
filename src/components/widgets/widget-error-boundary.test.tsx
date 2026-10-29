import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { widgetHeightClass } from '../../lib/widgets/heights';
import { WidgetErrorBoundary } from './widget-error-boundary';

function Explodes(): never {
    throw new Error('boom');
}

describe('WidgetErrorBoundary', () => {
    it('renders its child when nothing throws', () => {
        render(
            <WidgetErrorBoundary widgetName="Signups" height="medium">
                <p>fine</p>
            </WidgetErrorBoundary>,
        );

        expect(screen.getByText('fine')).toBeInTheDocument();
    });

    /*
     | The reason this boundary exists. Widget data comes from endpoints this
     | page does not own; one visualization's bad payload must not take the
     | other eleven widgets down with it.
     */
    it('contains a thrown render and names the widget', () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

        render(
            <div>
                <WidgetErrorBoundary widgetName="Signups" height="medium">
                    <Explodes />
                </WidgetErrorBoundary>
                <p>sibling survives</p>
            </div>,
        );

        expect(screen.getByRole('alert')).toHaveTextContent(/signups/i);
        expect(screen.getByText('sibling survives')).toBeInTheDocument();

        spy.mockRestore();
    });

    /*
     | A widget that crashed keeps its slot: the fallback is a card at the
     | widget's own height, so the row it sits in does not collapse.
     */
    it('shows the failure in a card at the widget height', () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

        const { container } = render(
            <WidgetErrorBoundary widgetName="Signups" height="tall">
                <Explodes />
            </WidgetErrorBoundary>,
        );

        expect(container.querySelector('[data-slot="card"]')).toHaveClass(
            widgetHeightClass('tall'),
        );
        expect(screen.getByRole('alert')).toHaveTextContent(
            'This widget could not be displayed.',
        );

        spy.mockRestore();
    });
});
