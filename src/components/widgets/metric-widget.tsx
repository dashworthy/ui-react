import type { JSX } from 'react';
import { WidgetFrame } from './widget-frame';
import type { DashboardWidget } from '../../lib/widgets/types';
import { useMetricData } from '../../lib/widgets/use-metric-data';
import type { FilterSetPayload } from '@dashworthy/visualizations-react';

type Props = {
    widget: DashboardWidget;
    filterSets: FilterSetPayload[];
};

/**
 * Renders a single metric widget: a large number inside its frame.
 *
 * Only the data is fetched. `Metric::handleData()` answers a flat scalar under
 * the literal key `value`, which is everything this renders — the schema (the
 * value header and floating-filter declarations) is not read here, so fetching
 * it would only be a wasted request the frame waited on.
 *
 * No caption is rendered beneath the value: the frame title already carries
 * the widget's name, and every real metric sets getWidgetName() equal to its
 * Value header, so a caption would only ever repeat the title.
 */
export function MetricWidget({ widget, filterSets }: Props): JSX.Element {
    const { value, status } = useMetricData(widget.widget.data_url, {
        filter_sets: filterSets,
    });

    const title = widget.name ?? widget.widget.name;

    return (
        <WidgetFrame title={title} height={widget.height} status={status}>
            <div className="flex h-full flex-col items-center justify-center gap-1">
                <span className="text-4xl font-bold">
                    {String(value ?? '—')}
                </span>
            </div>
        </WidgetFrame>
    );
}
