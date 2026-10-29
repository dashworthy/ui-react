import type { DatasetType } from './types';

export type ChartFamily = 'cartesian' | 'radial' | 'radar';

const FAMILIES: Record<DatasetType, ChartFamily> = {
    line: 'cartesian',
    bar: 'cartesian',
    area: 'cartesian',
    scatter: 'cartesian',
    bubble: 'cartesian',
    pie: 'radial',
    doughnut: 'radial',
    radar: 'radar',
};

export function datasetFamily(type: DatasetType): ChartFamily {
    return FAMILIES[type];
}

/**
 * Recharts composes cartesian series inside one ComposedChart, but a Pie and a
 * Line cannot share a chart at all. A definition mixing families is an author
 * error; report it so the widget can show its error state rather than throwing
 * partway through a render.
 */
export function chartFamilyFor(
    types: DatasetType[],
): { family: ChartFamily } | { error: 'mixed-families' } {
    const families = new Set(types.map(datasetFamily));

    if (families.size > 1) {
        return { error: 'mixed-families' };
    }

    return { family: [...families][0] ?? 'cartesian' };
}
