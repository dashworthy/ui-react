import { useVisualizationData } from '../../index';
import type { MetricDataResponse } from './types';

/**
 * A metric's value. Metric::handleData() answers a flat scalar under the
 * literal key `value`, not keyed by the schema's prefixed `value_...` field.
 * A null url (see DashboardWidget's `data_url`) posts nothing and reports
 * `failed`.
 */
export function useMetricData(dataUrl: string | null, request: object) {
    const { response, status, refetch } =
        useVisualizationData<MetricDataResponse>(dataUrl, request);

    return { value: response?.value ?? null, status, refetch };
}
