import type {
    ColumnVisibility,
    FloatingFilterSchema,
} from '../../grid';
import type {
    FilterSetPayload,
    SortPayload,
} from '@dashworthy/visualizations-react';

export type MetricSchema = {
    visualization_key: string;
    value: { field: string; header: string; meta: Record<string, unknown> };
    floating_filters: FloatingFilterSchema[];
};

/** Metric::handleData() returns a flat scalar under the literal key `value`. */
export type MetricDataResponse = { value: unknown };

export type ChartDatasetSchema = {
    field: string;
    header: string;
    type: DatasetType;
    meta: Record<string, unknown>;
};

export type ChartSchema = {
    visualization_key: string;
    label: { field: string; header: string; meta: Record<string, unknown> };
    datasets: ChartDatasetSchema[];
    floating_filters: FloatingFilterSchema[];
};

/** Chart::handleData() returns a bare array of rows — no wrapper. */
export type ChartDataResponse = Record<string, unknown>[];

export type DatasetType =
    | 'line'
    | 'bar'
    | 'pie'
    | 'doughnut'
    | 'scatter'
    | 'bubble'
    | 'area'
    | 'radar';

export type WidgetType = 'metric' | 'chart' | 'datagrid';

export type WidgetHeight = 'xs' | 'short' | 'medium' | 'tall' | 'xl' | 'auto';

/**
 * A widget as the section's catalog (`GET …/widgets`) lists it: what can be
 * placed on a dashboard, before it is placed. A placed widget's `widget` adds
 * the endpoint urls the server builds per request.
 */
export type CatalogWidget = {
    id: number;
    key: string;
    name: string;
    description: string;
    type: WidgetType;
    section: string;
    data_url?: string | null;
    schema_url?: string | null;
};

export type DashboardWidget = {
    id: number;
    widget_id: number;
    name: string | null;
    column_span: number;
    height: WidgetHeight;
    sort_order: number;
    filter_sets: FilterSetPayload[] | null;
    sorts: SortPayload[] | null;
    visibility: ColumnVisibility[] | null;
    widget: {
        id: number;
        key: string;
        name: string;
        description: string;
        type: WidgetType;
        /**
         * The widget's endpoints, built by the server for this request so they
         * carry whatever prefix its routes are mounted under (a tenant's, say).
         * Request them as given; never assemble one from a path. Null when the
         * widget's visualization or its routes are gone: the widget then shows
         * its error state without requesting anything.
         */
        data_url: string | null;
        schema_url: string | null;
        section: string;
    };
};

export type DashboardPayload = {
    id: number;
    name: string;
    section: string;
    owner_type: string | null;
    owner_id: number | null;
    created_at: string;
    updated_at: string;
    owner?: { id: number; name: string; email: string };
    dashboard_widgets?: DashboardWidget[];
    /**
     * Whether this is the acting actor's default dashboard. Present only on the
     * index listing (which computes it per actor); absent from a
     * single-dashboard response.
     */
    is_default?: boolean;
};

/**
 * One entry of `GET …/dashboards/{id}/revisions` (DashboardRevisionResource):
 * the layout as it stood just before a change, stamped with when that change
 * was made and by whom. The author is null when that identity no longer
 * exists.
 */
export type DashboardRevision = {
    id: number;
    created_at: string;
    created_by: { id: number; name: string | null } | null;
};

export type DashboardShowResponse = {
    dashboard: DashboardPayload;
    can: { update: boolean; delete: boolean };
};

/**
 * DashboardResource::collection() — the default Laravel `data` wrapper — plus
 * the acting user's rights in the section, so the create entry points can be
 * hidden from a user who may not use them.
 */
export type DashboardIndexResponse = {
    data: DashboardPayload[];
    can: { create: boolean; clone: boolean };
};
