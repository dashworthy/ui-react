import { useVisualizationData } from '../../index';
import type { ChartDataResponse } from './types';

/**
 * A chart's rows. Chart::handleData() answers a bare array, with no `data`
 * property to unwrap. A null url (see DashboardWidget's `data_url`) posts
 * nothing and reports `failed`.
 */
export function useChartData(dataUrl: string | null, request: object) {
    const { response, status, refetch } =
        useVisualizationData<ChartDataResponse>(dataUrl, request);

    return { rows: response ?? [], status, refetch };
}
