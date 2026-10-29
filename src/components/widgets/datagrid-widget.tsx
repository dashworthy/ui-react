import type { JSX } from 'react';
import { useMemo } from 'react';
import { WidgetFrame } from './widget-frame';
import type { DashboardWidget } from '../../lib/widgets/types';
import { useVisualizationSchema } from '../../index';
import { ManagedDataGrid } from '../../grid';
import {
    applySavedSettings,
    pruneColumnFilters,
} from '../../grid';
import type { GridSchema } from '../../grid';
import type { FilterSetPayload } from '@dashworthy/visualizations-react';

type Props = {
    widget: DashboardWidget;
    filterSets: FilterSetPayload[];
};

/**
 * Renders a single datagrid widget: the shared `ManagedDataGrid` embedded
 * inside a widget frame. `variant="embedded"` drops the grid's toolbar row
 * and its row selection: there is nothing to act on rows with here, and the
 * widget's settings decide its columns and sorts. The frame is `flush`, so
 * the table runs edge to edge in the card and insets its own first and last
 * columns, like shadcn's table in a card.
 *
 * The widget fetches the grid's schema itself rather than handing the grid a
 * `schemaUrl`, so the widget's saved sorts and column visibility can be laid
 * over the schema's defaults before the grid mounts (see
 * `applySavedSettings`). The grid then starts sorted, and with columns shown
 * or hidden, the way the widget was configured.
 *
 * `filterSets` is the widget's saved filters, as the dispatcher hands every
 * renderer: its column filters and its date ranges, fixed or rolling. The
 * grid applies them to every data request as `baseFilterSets`. The embedded
 * grid has no floating filter controls of its own, so a saved date range is
 * applied once. Saved column filters a column no longer takes are dropped
 * first (`pruneColumnFilters`), so a widget outlives a grid change instead of
 * failing every data request, as a saved view does.
 *
 * A widget the server gave no urls (its visualization or routes are gone)
 * embeds no grid — the grid is what fetches — and asks for its schema with a
 * null url, which fails, so the frame shows its error state instead. A
 * schema refused for want of a fresh confirmation shows the frame's locked
 * state; the embedded grid shows its own if a later data request is refused.
 */
export function DataGridWidget({ widget, filterSets }: Props): JSX.Element {
    const title = widget.name ?? widget.widget.name;
    const { data_url: dataUrl, schema_url: schemaUrl } = widget.widget;
    const hasEndpoints = dataUrl !== null && schemaUrl !== null;
    const { schema, status } = useVisualizationSchema<GridSchema>(
        hasEndpoints ? schemaUrl : null,
    );
    const configured = useMemo(
        () =>
            schema
                ? applySavedSettings(schema, widget.sorts, widget.visibility)
                : null,
        [schema, widget.sorts, widget.visibility],
    );
    const baseFilterSets = useMemo(
        () =>
            schema
                ? pruneColumnFilters(schema.columns, filterSets)
                : filterSets,
        [schema, filterSets],
    );

    return (
        <WidgetFrame title={title} height={widget.height} status={status} flush>
            {hasEndpoints && configured && (
                <ManagedDataGrid
                    variant="embedded"
                    dataUrl={dataUrl}
                    schema={configured}
                    baseFilterSets={baseFilterSets}
                />
            )}
        </WidgetFrame>
    );
}
