import { useVisualizationData } from '../use-visualization-data';

/** A schema request has no body. */
const NO_BODY = {};

/**
 * A visualization's schema, fetched over XHR once per url. A dashboard cannot
 * push schemas as Inertia props: which visualizations are on it is data, not
 * known until it loads. A null url (see DashboardWidget's `schema_url`) posts
 * nothing and reports `failed`.
 */
export function useVisualizationSchema<T>(schemaUrl: string | null) {
    const { response, status } = useVisualizationData<T>(schemaUrl, NO_BODY);

    return { schema: response, status };
}
