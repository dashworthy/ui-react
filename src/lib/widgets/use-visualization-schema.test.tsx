import { renderHook as renderHookBare, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Route } from '../../adapter';
import { adapterWrapper, testAdapter } from '../../test-support';
import { useVisualizationSchema } from './use-visualization-schema';

const post = vi.fn();
const transform = vi.fn();
let response: unknown = null;



/*
 | The adapter's `request`, as the old useHttp mock answered: `post(url)`
 | resolves the response (ok) or rejects (failed), and `transform` receives
 | the body.
 */
const adapter = testAdapter({
    request: (route: Route, body?: object) => {
        transform(() => body);

        return Promise.resolve(post(route.url)).then(
            (data: unknown) => ({ status: 'ok' as const, data }),
            () => ({ status: 'failed' as const }),
        );
    },
});
const wrapper = adapterWrapper(adapter);
const renderHook = ((callback, options) =>
    renderHookBare(callback, { wrapper, ...options })) as typeof renderHookBare;

beforeEach(() => {
    post.mockReset().mockImplementation(() => Promise.resolve(response));
    transform.mockReset();
    response = { visualization_key: 'metrics.total-tenants' };
});

describe('useVisualizationSchema', () => {
    it('fetches the schema once for a url', async () => {
        const { rerender } = renderHook(() =>
            useVisualizationSchema('/metrics/total-tenants/schema'),
        );

        rerender();

        await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    });

    it('exposes the fetched schema', async () => {
        const { result } = renderHook(() =>
            useVisualizationSchema<{ visualization_key: string }>(
                '/metrics/total-tenants/schema',
            ),
        );

        await waitFor(() =>
            expect(result.current.schema?.visualization_key).toBe(
                'metrics.total-tenants',
            ),
        );
    });

    it('surfaces a non-422 fetch failure as failed', async () => {
        // A 500, network error or 403 answers `failed`; the hook must surface
        // it through its own status, not leave it ready.
        post.mockImplementation(() => Promise.reject(new Error('boom')));

        const { result } = renderHook(() =>
            useVisualizationSchema('/metrics/total-tenants/schema'),
        );

        await waitFor(() => expect(post).toHaveBeenCalled());
        await waitFor(() => expect(result.current.status).toBe('failed'));
    });

    it('clears a failure once a different url is fetched successfully', async () => {
        post.mockImplementationOnce(() => Promise.reject(new Error('boom')));

        const { result, rerender } = renderHook(
            ({ url }) => useVisualizationSchema(url),
            { initialProps: { url: '/metrics/total-tenants/schema' } },
        );

        await waitFor(() => expect(result.current.status).toBe('failed'));

        rerender({ url: '/metrics/total-admin-users/schema' });

        await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
        expect(result.current.status).not.toBe('failed');
    });

    /*
     | The server sends no url for a widget whose visualization or routes are
     | gone. There is nothing to ask, so the hook asks nothing and reports the
     | failure straight away, as it would a failed fetch.
     */
    it('posts nothing and reports failed when there is no url', () => {
        const { result } = renderHook(() => useVisualizationSchema(null));

        expect(post).not.toHaveBeenCalled();
        expect(result.current.status).toBe('failed');
    });
});
