import { fn } from 'storybook/test';
import type { RequestOutcome, Route, UiAdapter } from '../src/adapter';

/**
 * How a story answers one route: an outcome, a function of the request body
 * that returns one, or `'pending'` for a request that never settles (a
 * loading state).
 */
export type FakeResponse =
    | RequestOutcome<unknown>
    | ((body: object | undefined) => RequestOutcome<unknown>)
    | 'pending';

/**
 * What a story sets under `parameters.adapter`. `responses` is keyed by
 * `"METHOD url"` (`"POST /grids/users/data"`) or by url alone for any method;
 * an unknown route answers `failed`.
 */
export type FakeAdapterParameters = {
    responses?: Record<string, FakeResponse>;
    timezone?: string;
    confirmAvailable?: boolean;
    /** Milliseconds every settled answer waits, so loading states flash as on a real server. */
    latency?: number;
};

/** An adapter with no server behind it, answering from the story's canned responses. */
export function fakeAdapter({
    responses = {},
    timezone = 'UTC',
    confirmAvailable = false,
    latency = 150,
}: FakeAdapterParameters = {}): UiAdapter {
    const request = <T>(route: Route, body?: object): Promise<RequestOutcome<T>> => {
        const response =
            responses[`${route.method.toUpperCase()} ${route.url}`] ??
            responses[route.url] ??
            ({ status: 'failed' } as const);

        if (response === 'pending') {
            return new Promise(() => {});
        }

        const outcome = typeof response === 'function' ? response(body) : response;

        return new Promise((resolve) =>
            setTimeout(() => resolve(outcome as RequestOutcome<T>), latency),
        );
    };

    return {
        request: fn(request).mockName('request') as UiAdapter['request'],
        timezone,
        confirm: {
            available: confirmAvailable,
            open: fn().mockName('confirm.open'),
        },
        notifyFailure: fn().mockName('notifyFailure'),
    };
}
