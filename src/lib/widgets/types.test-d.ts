import { describe, expectTypeOf, it } from 'vitest';
import type {
    ChartSchema,
    DashboardPayload,
    DashboardShowResponse,
    DashboardWidget,
    WidgetHeight,
} from './types';

describe('widget types', () => {
    it('constrains height to the six enum cases', () => {
        expectTypeOf<WidgetHeight>().toEqualTypeOf<
            'xs' | 'short' | 'medium' | 'tall' | 'xl' | 'auto'
        >();
    });

    it('carries the widget definition alongside the placement', () => {
        expectTypeOf<DashboardWidget>().toHaveProperty('column_span');
        expectTypeOf<DashboardWidget>().toHaveProperty('widget');
    });

    it('types a chart dataset by its rendering kind', () => {
        expectTypeOf<
            ChartSchema['datasets'][number]['type']
        >().toExtend<string>();
    });

    it('no longer models the sharing that was removed server-side', () => {
        // DashboardResource emits only { update, delete } — the `share` ability
        // and the `shares` collection are gone. Indexing either removed key must
        // be a type error; the @ts-expect-error is what fails if it comes back.
        // @ts-expect-error — `share` was removed from the dashboard policy.
        expectTypeOf<DashboardShowResponse['can']['share']>();
        // @ts-expect-error — `shares` was removed from the dashboard payload.
        expectTypeOf<DashboardPayload['shares']>();
    });
});
