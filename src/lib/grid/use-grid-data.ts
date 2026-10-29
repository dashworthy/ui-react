import { useVisualizationData } from '../use-visualization-data';
import type { GridDataResponse, GridRequestBody, GridRow } from './types';

/**
 * A grid's rows and paginator meta for one request. While `enabled` is false
 * nothing is posted (a page grid waiting for its saved views).
 */
export function useGridData(
    dataUrl: string,
    request: GridRequestBody,
    enabled = true,
) {
    const { response, status, refetch } =
        useVisualizationData<GridDataResponse>(dataUrl, request, { enabled });
    const rows: GridRow[] = response?.data ?? [];

    return { rows, meta: response, status, refetch };
}
