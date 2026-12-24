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

/* The answers the fake adapters have been asked for and have yet to give. */
const unanswered = new Set<Promise<unknown>>();

/**
 * Settles once every answer a fake adapter was asked for is given, and what
 * each answer settles has run, an answer asked for meanwhile too. A
 * `'pending'` answer is never given, so it does not count. A test that
 * unmounts a story before its answer awaits this before its page goes away:
 * React reads `window` to set state, even for a story that is no longer
 * mounted, and an answer given later throws there. Each round waits a turn
 * of the event loop, so what an answer settles, however many steps on, has
 * run, and a timer, such as a test's timeout, can always fire.
 */
export async function allAnswered(): Promise<void> {
    do {
        await Promise.all(unanswered);
        await new Promise((resolve) => setTimeout(resolve, 0));
    } while (unanswered.size > 0);
}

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

        const answer = new Promise<RequestOutcome<T>>((resolve) =>
            setTimeout(() => resolve(outcome as RequestOutcome<T>), latency),
        );

        unanswered.add(answer);
        void answer.then(() => unanswered.delete(answer));

        return answer;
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
