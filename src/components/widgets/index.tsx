import type { JSX } from 'react';
import { ChartWidget } from './chart-widget';
import { DataGridWidget } from './datagrid-widget';
import { MetricWidget } from './metric-widget';
import { WidgetErrorBoundary } from './widget-error-boundary';
import type { DashboardWidget } from '../../lib/widgets/types';
import { Alert, AlertDescription, AlertTitle } from '../../index';
import type { FilterSetPayload } from '@dashworthy/visualizations-react';

type Props = {
    widget: DashboardWidget;
};

function renderWidgetBody(
    widget: DashboardWidget,
    filterSets: FilterSetPayload[],
): JSX.Element {
    switch (widget.widget.type) {
        case 'metric':
            return <MetricWidget widget={widget} filterSets={filterSets} />;
        case 'chart':
            return <ChartWidget widget={widget} filterSets={filterSets} />;
        case 'datagrid':
            return <DataGridWidget widget={widget} filterSets={filterSets} />;
        default:
            // widgets.type is a plain string column with no database constraint,
            // deliberately, so a consumer can define their own visualization
            // type. An unknown type is therefore a normal outcome, not a crash.
            return (
                <Alert variant="destructive">
                    <AlertTitle>Unknown widget type</AlertTitle>
                    <AlertDescription>
                        {`"${widget.widget.type}" is not a visualization type this dashboard knows how to render.`}
                    </AlertDescription>
                </Alert>
            );
    }
}

/**
 * The widget dispatcher: switches on `widget.widget.type` to pick a renderer
 * and hands it the widget's saved `filter_sets`, exactly as saved, to send
 * with its data requests: column filters, and date ranges either fixed or
 * rolling ("-N days", which the server resolves).
 *
 * A widget's date filters are set only in its settings sheet, so the
 * dashboard shows no floating filter bar for any widget type. The filters
 * follow the widget prop, so a saved layout's new settings reach the
 * renderer without a remount.
 */
export function WidgetRenderer({ widget }: Props): JSX.Element {
    const title = widget.name ?? widget.widget.name;

    return (
        <WidgetErrorBoundary widgetName={title} height={widget.height}>
            {renderWidgetBody(widget, widget.filter_sets ?? [])}
        </WidgetErrorBoundary>
    );
}
