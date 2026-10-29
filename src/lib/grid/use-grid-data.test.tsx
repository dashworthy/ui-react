import { act, renderHook as renderHookBare, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Route } from '../../adapter';
import { adapterWrapper, testAdapter } from '../../test-support';
import type { GridRequestBody } from './types';
import { useGridData } from './use-grid-data';

const post = vi.fn();
const transform = vi.fn();
let response: unknown = null;


const request: GridRequestBody = {
    per_page: 50,
    page: 1,
    sorts: [],
    filter_sets: [],
};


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
    response = {
        data: [{ column_id: 1 }],
        current_page: 1,
        per_page: 50,
        total: 1,
        last_page: 1,
        from: 1,
        to: 1,
    };
});

describe('useGridData', () => {
    it('posts the request body to the data url on mount and returns rows', async () => {
        const { result } = renderHook(() =>
            useGridData('/grids/users/data', request),
        );
        await waitFor(() =>
            expect(adapter.request).toHaveBeenCalledWith(
                { url: '/grids/users/data', method: 'post' },
                request,
                expect.objectContaining({ confirmsLocally: true }),
            ),
        );
        expect(transform).toHaveBeenCalled();
        await waitFor(() =>
            expect(result.current.rows).toEqual([{ column_id: 1 }]),
        );
        expect(result.current.meta?.total).toBe(1);
    });

    it('waits while disabled, then fetches once when enabled', async () => {
        const { rerender } = renderHook(
            ({ enabled }) => useGridData('/grids/users/data', request, enabled),
            { initialProps: { enabled: false } },
        );

        expect(post).not.toHaveBeenCalled();

        rerender({ enabled: true });

        await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    });

    it('refetches when the request changes', async () => {
        const { rerender } = renderHook(
            ({ req }) => useGridData('/grids/users/data', req),
            {
                initialProps: { req: request },
            },
        );
        await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
        rerender({ req: { ...request, page: 2 } });
        await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    });

    it('exposes a manual refetch', async () => {
        const { result } = renderHook(() =>
            useGridData('/grids/users/data', request),
        );
        await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
        await act(async () => {
            await result.current.refetch();
        });
        expect(post).toHaveBeenCalledTimes(2);
        expect(result.current.status).toBe('ready');
    });

    it('surfaces a non-422 fetch failure as failed', async () => {
        // A 500, network error or 403 answers `failed`; the hook must surface
        // it through its own status, not leave it ready.
        post.mockImplementation(() => Promise.reject(new Error('boom')));
        const { result } = renderHook(() =>
            useGridData('/grids/users/data', request),
        );
        await waitFor(() => expect(post).toHaveBeenCalled());
        await waitFor(() => expect(result.current.status).toBe('failed'));
    });

    it('clears a failure once the request changes and the refetch succeeds', async () => {
        post.mockImplementationOnce(() => Promise.reject(new Error('boom')));
        const { result, rerender } = renderHook(
            ({ req }) => useGridData('/grids/users/data', req),
            { initialProps: { req: request } },
        );
        await waitFor(() => expect(result.current.status).toBe('failed'));

        rerender({ req: { ...request, page: 2 } });

        await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(result.current.status).toBe('ready'));
    });

    it('clears the failure as soon as a manual refetch starts', async () => {
        post.mockImplementationOnce(() => Promise.reject(new Error('boom')));
        const { result } = renderHook(() =>
            useGridData('/grids/users/data', request),
        );
        await waitFor(() => expect(result.current.status).toBe('failed'));

        post.mockImplementationOnce(() => new Promise(() => {}));
        act(() => {
            void result.current.refetch();
        });

        expect(result.current.status).toBe('loading');
    });
});
