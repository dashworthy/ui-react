import type { Meta, StoryObj } from '@storybook/react-vite';

import type { FakeAdapterParameters } from '../../../.storybook/fake-adapter';
import type { ChartSchema, DashboardWidget, DatasetType, MetricSchema, WidgetType } from '../../lib/widgets/types';
import { WidgetRenderer } from './index';

/** A placed widget of `type`, with endpoints under `/widgets/<key>`. */
function placed(id: number, type: WidgetType, key: string, name: string, overrides: Partial<DashboardWidget> = {}): DashboardWidget {
    return {
        id,
        widget_id: id,
        name: null,
        column_span: 6,
        height: 'medium',
        sort_order: id,
        filter_sets: null,
        sorts: null,
        visibility: null,
        widget: {
            id,
            key,
            name,
            description: '',
            type,
            section: 'app',
            data_url: `/widgets/${key}/data`,
            schema_url: `/widgets/${key}/schema`,
        },
        ...overrides,
    };
}

const metricSchema: MetricSchema = {
    visualization_key: 'metrics.total-users',
    value: { field: 'value', header: 'Total users', meta: {} },
    floating_filters: [],
};

function chartSchema(key: string, types: DatasetType[]): ChartSchema {
    return {
        visualization_key: key,
        label: { field: 'label_Date', header: 'Date', meta: {} },
        datasets: types.map((type, index) => ({
            field: `dataset_${['Signups', 'Logins', 'Invites'][index]}`,
            header: ['Signups', 'Logins', 'Invites'][index],
            type,
            meta: {},
        })),
        floating_filters: [],
    };
}

/** Thirty days of made-up activity, ending on a fixed date so the story looks the same every day. */
const days = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 8, 24 + index));

    return {
        label_Date: date.toISOString().slice(0, 10),
        dataset_Signups: 20 + Math.round(12 * Math.sin(index / 3)) + (index % 5),
        dataset_Logins: 60 + Math.round(25 * Math.cos(index / 4)) + (index % 7),
        dataset_Invites: 5 + (index % 6),
    };
});

const slices = [
    { label_Date: 'Owner', dataset_Signups: 4 },
    { label_Date: 'Admin', dataset_Signups: 11 },
    { label_Date: 'Member', dataset_Signups: 58 },
];

function responses(key: string, schema: unknown, data: unknown): FakeAdapterParameters['responses'] {
    return {
        [`/widgets/${key}/schema`]: { status: 'ok', data: schema },
        [`/widgets/${key}/data`]: { status: 'ok', data },
    };
}

const meta = {
    title: 'Widgets/WidgetRenderer',
    component: WidgetRenderer,
    parameters: { layout: 'padded' },
    decorators: [
        (Story) => (
            <div className="w-[560px]">
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof WidgetRenderer>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Metric: Story = {
    args: { widget: placed(1, 'metric', 'total-users', 'Total users', { height: 'short' }) },
    parameters: { adapter: { responses: responses('total-users', metricSchema, { value: 1284 }) } },
};

export const LineChart: Story = {
    args: { widget: placed(2, 'chart', 'activity', 'Activity') },
    parameters: { adapter: { responses: responses('activity', chartSchema('charts.activity', ['line', 'line']), days) } },
};

export const BarChart: Story = {
    args: { widget: placed(3, 'chart', 'signups', 'Signups') },
    parameters: { adapter: { responses: responses('signups', chartSchema('charts.signups', ['bar']), days) } },
};

export const StackedArea: Story = {
    args: { widget: placed(4, 'chart', 'stacked', 'Signups, logins and invites') },
    parameters: { adapter: { responses: responses('stacked', chartSchema('charts.stacked', ['area', 'area', 'area']), days) } },
};

export const Doughnut: Story = {
    args: { widget: placed(5, 'chart', 'roles', 'Users by role') },
    parameters: { adapter: { responses: responses('roles', chartSchema('charts.roles', ['doughnut']), slices) } },
};

export const Loading: Story = {
    args: { widget: placed(6, 'metric', 'slow', 'Total users', { height: 'short' }) },
    parameters: { adapter: { responses: { '/widgets/slow/data': 'pending' } } },
};

export const Failed: Story = {
    args: { widget: placed(7, 'chart', 'broken', 'Activity') },
    parameters: { adapter: { responses: { '/widgets/broken/schema': { status: 'failed' } } } },
};

export const Locked: Story = {
    args: { widget: placed(8, 'metric', 'secret', 'Revenue', { height: 'short' }) },
    parameters: { adapter: { responses: { '/widgets/secret/data': { status: 'locked' } }, confirmAvailable: true } },
};

/** The server gave the widget no endpoints (its visualization was removed): it requests nothing. */
export const Unavailable: Story = {
    args: {
        widget: placed(9, 'chart', 'gone', 'Removed chart', {
            widget: { ...placed(9, 'chart', 'gone', 'Removed chart').widget, data_url: null, schema_url: null },
        }),
    },
};
