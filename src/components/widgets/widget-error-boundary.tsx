import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { WidgetFrame } from './widget-frame';
import type { WidgetHeight } from '../../lib/widgets/types';

type Props = { widgetName: string; height: WidgetHeight; children: ReactNode };
type State = { failed: boolean };

/**
 * Contains a thrown render to one widget.
 *
 * Widget payloads come from visualization endpoints this page does not own,
 * and a dashboard renders up to a dozen of them. Without a boundary per
 * widget, one malformed payload blanks the entire dashboard — including the
 * eleven widgets that were fine.
 *
 * The failure shows in a frame at the widget's own height, the way a failed
 * fetch does, so a crashed widget keeps its slot in the row.
 */
export class WidgetErrorBoundary extends Component<Props, State> {
    state: State = { failed: false };

    static getDerivedStateFromError(): State {
        return { failed: true };
    }

    componentDidCatch(error: Error, info: ErrorInfo): void {
        console.error(`Widget "${this.props.widgetName}" failed`, error, info);
    }

    render(): ReactNode {
        if (this.state.failed) {
            return (
                <WidgetFrame
                    title={this.props.widgetName}
                    height={this.props.height}
                    status="failed"
                >
                    {null}
                </WidgetFrame>
            );
        }

        return this.props.children;
    }
}
