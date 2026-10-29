import { renderHook as renderHookBare, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testAdapter } from '../../test-support';
import { UiAdapterProvider } from '../../adapter';
import { useMetricData } from './use-metric-data';

const post = vi.fn();
const transform = vi.fn();
let response: unknown = null;

/*
 | The adapter's `request`, as the old useHttp mock answered: `post(url)`
 | resolves the response (ok) or rejects (failed), and `transform` receives
 | the body.
 */
const adapter = testAdapter();

adapter.request.mockImplementation((route, body) => {
    transform(() => body);

    return Promise.resolve(post(route.url)).then(
        (data: unknown) => ({ status: 'ok' as const, data }),
        () => ({ status: 'failed' as const }),
    );
});

const renderHook = ((callback, options) =>
    renderHookBare(callback, {
        wrapper: ({ children }) => (
            <UiAdapterProvider adapter={adapter}>{children}</UiAdapterProvider>
        ),
        ...options,
    })) as typeof renderHookBare;

beforeEach(() => {
    post.mockReset().mockImplementation(() => Promise.resolve(response));
    transform.mockReset();
    response = null;
});

describe('useMetricData', () => {
    it("extracts value from Metric::handleData()'s flat { value } response", async () => {
        response = { value: 42 };

        const { result } = renderHook(() =>
            useMetricData('/metrics/total-tenants/data', { filter_sets: [] }),
        );

        await waitFor(() => expect(result.current.value).toBe(42));
    });

    it('returns null, not undefined, when there is no response yet', async () => {
        response = null;

        const { result } = renderHook(() =>
            useMetricData('/metrics/total-tenants/data', { filter_sets: [] }),
        );

        expect(result.current.value).toBeNull();
        await waitFor(() => expect(result.current.status).toBe('ready'));
        expect(result.current.value).toBeNull();
    });

    it('does not refetch when rerendered with an equivalent but freshly-built request', async () => {
        const { rerender } = renderHook(() =>
            useMetricData('/metrics/total-tenants/data', { filter_sets: [] }),
        );

        await waitFor(() => expect(post).toHaveBeenCalledTimes(1));

        rerender();
        rerender();

        await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    });

    it('surfaces a non-422 fetch failure as failed', async () => {
        // useHttp.hasErrors is set only on a 422 validation response; a 500,
        // network error, or 403 rejects the post promise instead. The hook must
        // surface those through its own status, not leave it ready.
        post.mockImplementation(() => Promise.reject(new Error('boom')));

        const { result } = renderHook(() =>
            useMetricData('/metrics/total-tenants/data', { filter_sets: [] }),
        );

        await waitFor(() => expect(post).toHaveBeenCalled());
        await waitFor(() => expect(result.current.status).toBe('failed'));
    });

    it('clears a failure once the filters change and the refetch succeeds', async () => {
        post.mockImplementationOnce(() => Promise.reject(new Error('boom')));

        const { result, rerender } = renderHook(
            ({ request }) =>
                useMetricData('/metrics/total-tenants/data', request),
            { initialProps: { request: { filter_sets: [] as unknown[] } } },
        );

        await waitFor(() => expect(result.current.status).toBe('failed'));

        rerender({ request: { filter_sets: [{ id: 1 }] } });

        await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(result.current.status).toBe('ready'));
    });

    /*
     | The server sends no url for a widget whose visualization or routes are
     | gone. There is nothing to ask, so the hook asks nothing and reports the
     | failure straight away, as it would a failed fetch.
     */
    it('posts nothing and reports failed when there is no url', () => {
        const { result } = renderHook(() =>
            useMetricData(null, { filter_sets: [] }),
        );

        expect(post).not.toHaveBeenCalled();
        expect(result.current.status).toBe('failed');
    });
});
