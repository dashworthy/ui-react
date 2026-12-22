import {
    act,
    renderHook as renderHookBase,
    waitFor,
} from '@testing-library/react';
import type { RenderHookOptions } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { RequestOptions, RequestOutcome } from '../adapter';
import { adapterWrapper, testAdapter } from '../test-support';
import type { TestAdapter } from '../test-support';
import { useVisualizationData, worst } from './use-visualization-data';

let adapter: TestAdapter;
let request: TestAdapter['request'];
const response = { value: 3 };

/** What the adapter answers a 423 with. */
const locked: RequestOutcome<never> = { status: 'locked' };

/** A route stub of the shape the hook posts to. */
const route = (url: string) => ({ url, method: 'post' });

/** The options a request was sent with. */
const optionsOf = (call: number): RequestOptions =>
    request.mock.calls[call][2 as never] as RequestOptions;

function renderHook<Result, Props>(
    hook: (props: Props) => Result,
    options: Omit<RenderHookOptions<Props>, 'wrapper'> = {},
) {
    return renderHookBase(hook, {
        ...options,
        wrapper: adapterWrapper(adapter),
    });
}

beforeEach(() => {
    adapter = testAdapter();
    request = adapter.request;
    request.mockImplementation(() =>
        Promise.resolve({ status: 'ok', data: response }),
    );
});

describe('useVisualizationData', () => {
    it('posts the body to the url and answers the response', async () => {
        const { result } = renderHook(() =>
            useVisualizationData<{ value: number }>('/metrics/x/data', {
                a: 1,
            }),
        );

        await waitFor(() =>
            expect(request).toHaveBeenCalledWith(
                route('/metrics/x/data'),
                { a: 1 },
                expect.objectContaining({ confirmsLocally: true }),
            ),
        );
        await waitFor(() =>
            expect(result.current.response).toEqual({ value: 3 }),
        );
    });

    it('posts once for an equal, freshly built body', async () => {
        const { rerender } = renderHook(
            ({ body }) => useVisualizationData('/u', body),
            { initialProps: { body: { a: 1 } } },
        );

        await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
        rerender({ body: { a: 1 } });
        expect(request).toHaveBeenCalledTimes(1);
    });

    it('waits while disabled, then posts once', async () => {
        const { rerender } = renderHook(
            ({ enabled }) => useVisualizationData('/u', {}, { enabled }),
            { initialProps: { enabled: false } },
        );

        expect(request).not.toHaveBeenCalled();
        rerender({ enabled: true });
        await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    });

    it('posts nothing on refetch while disabled', async () => {
        const { result } = renderHook(() =>
            useVisualizationData('/u', {}, { enabled: false }),
        );

        await act(async () => {
            await result.current.refetch();
        });

        expect(request).not.toHaveBeenCalled();
        expect(result.current.status).toBe('ready');
    });

    it('posts nothing and reports failed with no url', () => {
        const { result } = renderHook(() => useVisualizationData(null, {}));

        expect(request).not.toHaveBeenCalled();
        expect(result.current.status).toBe('failed');
    });

    it('is loading from the first render, then ready', async () => {
        const { result } = renderHook(() => useVisualizationData('/u', {}));

        expect(result.current.status).toBe('loading');
        await waitFor(() => expect(result.current.status).toBe('ready'));
    });

    it('is ready, not loading, while disabled', () => {
        const { result } = renderHook(() =>
            useVisualizationData('/u', {}, { enabled: false }),
        );

        expect(result.current.status).toBe('ready');
    });

    it('stays out of loading when a retry has no url to post to', async () => {
        const { result } = renderHook(() => useVisualizationData(null, {}));

        await act(async () => {
            await result.current.refetch();
        });

        expect(request).not.toHaveBeenCalled();
        expect(result.current.status).toBe('failed');
    });

    it('reports a failed request as failed, and a retry clears it at once', async () => {
        request.mockResolvedValueOnce({ status: 'failed' });
        const { result } = renderHook(() => useVisualizationData('/u', {}));

        await waitFor(() => expect(result.current.status).toBe('failed'));

        request.mockReturnValueOnce(new Promise(() => {}));
        act(() => {
            void result.current.refetch();
        });

        expect(result.current.status).toBe('loading');
    });

    it('posts again for a changed body or url', async () => {
        const { rerender } = renderHook(
            ({ url, body }) => useVisualizationData(url, body),
            { initialProps: { url: '/u', body: { page: 1 } } },
        );

        await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
        rerender({ url: '/u', body: { page: 2 } });
        await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
        rerender({ url: '/v', body: { page: 2 } });
        await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
        expect(request).toHaveBeenLastCalledWith(
            route('/v'),
            { page: 2 },
            expect.objectContaining({ confirmsLocally: true }),
        );
    });

    it('clears an old failure when its request comes round again', async () => {
        request.mockResolvedValueOnce({ status: 'failed' });
        const { result, rerender } = renderHook(
            ({ page }) => useVisualizationData('/u', { page }),
            { initialProps: { page: 1 } },
        );

        await waitFor(() => expect(result.current.status).toBe('failed'));

        request.mockResolvedValueOnce({
            status: 'invalid',
            errors: { page: 'Invalid.' },
        });
        rerender({ page: 2 });
        await waitFor(() => expect(request).toHaveBeenCalledTimes(2));

        request.mockReturnValueOnce(new Promise(() => {}));
        rerender({ page: 1 });
        await waitFor(() => expect(request).toHaveBeenCalledTimes(3));

        expect(result.current.status).toBe('loading');
    });

    it('aborts the request in flight, and a superseded settle neither fails nor ends loading', async () => {
        let failFirst: (outcome: RequestOutcome<never>) => void = () => {};
        let resolveSecond: (
            outcome: RequestOutcome<{ value: number }>,
        ) => void = () => {};
        request
            .mockReturnValueOnce(
                new Promise((resolve) => {
                    failFirst = resolve;
                }),
            )
            .mockReturnValueOnce(
                new Promise((resolve) => {
                    resolveSecond = resolve;
                }),
            );
        const { result, rerender } = renderHook(
            ({ page }) => useVisualizationData('/u', { page }),
            { initialProps: { page: 1 } },
        );

        await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
        expect(optionsOf(0).signal?.aborted).toBe(false);
        rerender({ page: 2 });
        await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
        expect(optionsOf(0).signal?.aborted).toBe(true);
        expect(optionsOf(1).signal?.aborted).toBe(false);

        await act(async () => {
            failFirst({ status: 'failed' });
        });

        expect(result.current.status).toBe('loading');

        await act(async () => {
            resolveSecond({ status: 'ok', data: { value: 2 } });
        });

        expect(result.current.status).toBe('ready');
    });

    it('shows the newest response when an older request settles last, with no help from the abort', async () => {
        const settle: Array<(data: { page: number }) => void> = [];
        request.mockImplementation(
            () =>
                new Promise((resolve) => {
                    settle.push((data) => resolve({ status: 'ok', data }));
                }),
        );
        const { result, rerender } = renderHook(
            ({ page }) =>
                useVisualizationData<{ page: number }>('/u', { page }),
            { initialProps: { page: 1 } },
        );

        await waitFor(() => expect(settle).toHaveLength(1));
        rerender({ page: 2 });
        await waitFor(() => expect(settle).toHaveLength(2));
        rerender({ page: 3 });
        await waitFor(() => expect(settle).toHaveLength(3));

        await act(async () => {
            settle[2]({ page: 3 });
        });
        await act(async () => {
            settle[1]({ page: 2 });
            settle[0]({ page: 1 });
        });

        expect(result.current.response).toEqual({ page: 3 });
        expect(result.current.status).toBe('ready');
    });

    /*
     | A grid keeps its old rows on screen while the next page loads, so the
     | response outlives the request it came from until a newer one lands.
     */
    it('keeps the last response while a newer request loads', async () => {
        const { result, rerender } = renderHook(
            ({ page }) =>
                useVisualizationData<{ value: number }>('/u', { page }),
            { initialProps: { page: 1 } },
        );

        await waitFor(() => expect(result.current.status).toBe('ready'));

        request.mockReturnValueOnce(new Promise(() => {}));
        rerender({ page: 2 });

        expect(result.current.status).toBe('loading');
        expect(result.current.response).toEqual({ value: 3 });
    });
    /*
     | A 422 is an `invalid` outcome. The failure is recorded against the
     | request that got the 422, so a superseded request's 422 cannot leak
     | into a newer request's state.
     */
    it('reports a 422 on the latest request as failed', async () => {
        request.mockResolvedValueOnce({
            status: 'invalid',
            errors: { page: 'Invalid.' },
        });
        const { result } = renderHook(() => useVisualizationData('/u', {}));

        await waitFor(() => expect(result.current.status).toBe('failed'));
    });

    it("does not let a superseded request's 422 leak into the newer one", async () => {
        const settle: Array<
            (outcome: RequestOutcome<{ page: number }>) => void
        > = [];
        request.mockImplementation(
            () =>
                new Promise((resolve) => {
                    settle.push(resolve);
                }),
        );
        const { result, rerender } = renderHook(
            ({ page }) =>
                useVisualizationData<{ page: number }>('/u', { page }),
            { initialProps: { page: 1 } },
        );

        await waitFor(() => expect(settle).toHaveLength(1));
        rerender({ page: 2 });
        await waitFor(() => expect(settle).toHaveLength(2));

        await act(async () => {
            settle[0]({ status: 'invalid', errors: { page: 'Invalid.' } });
        });
        await act(async () => {
            settle[1]({ status: 'ok', data: { page: 2 } });
        });

        expect(result.current.status).toBe('ready');
        expect(result.current.response).toEqual({ page: 2 });
    });

    it.todo(
        'does not report failed while useHttp still holds an old 422 (no shared hasErrors exists behind the adapter; each outcome belongs to its own request)',
    );

    /*
     | A 423 is the endpoint asking for a fresh confirmation. The request was
     | marked to handle that itself, so it is reported as locked, for the
     | caller to show a button to confirm, not as a failure.
     */
    it('reports a 423 as locked, not as failed, until a retry', async () => {
        request.mockResolvedValueOnce(locked);
        const { result } = renderHook(() =>
            useVisualizationData('/grids/invitations/data', {}),
        );

        await waitFor(() => expect(result.current.status).toBe('locked'));

        await act(async () => {
            await result.current.refetch();
        });

        expect(result.current.status).toBe('ready');
        expect(result.current.response).toEqual({ value: 3 });
    });

    /*
     | Only the latest request may count: an older request's 423 that settles
     | after a newer request began must not lock the newer one. A retry reuses
     | the same key, so the key alone cannot tell the two requests apart; only
     | the superseded guard can.
     */
    it("does not let a superseded request's 423 lock the newer one", async () => {
        const settle: Array<
            (outcome: RequestOutcome<{ page: number }>) => void
        > = [];
        request.mockImplementation(
            () =>
                new Promise((resolve) => {
                    settle.push(resolve);
                }),
        );
        const { result } = renderHook(() =>
            useVisualizationData<{ page: number }>('/u', { page: 1 }),
        );

        await waitFor(() => expect(settle).toHaveLength(1));
        let retry: Promise<void> = Promise.resolve();
        act(() => {
            retry = result.current.refetch();
        });
        await waitFor(() => expect(settle).toHaveLength(2));

        await act(async () => {
            settle[0](locked);
        });
        await act(async () => {
            settle[1]({ status: 'ok', data: { page: 1 } });
            await retry;
        });

        expect(result.current.status).toBe('ready');
        expect(result.current.response).toEqual({ page: 1 });
    });

    it.each([
        ['body', { url: '/u', page: 1 }, { url: '/u', page: 2 }],
        ['url', { url: '/u', page: 1 }, { url: '/v', page: 1 }],
    ])(
        'starts clean when the %s changes after a 423',
        async (_, first, next) => {
            request.mockResolvedValueOnce(locked);
            const { result, rerender } = renderHook(
                ({ url, page }) =>
                    useVisualizationData<{ value: number }>(url, { page }),
                { initialProps: first },
            );

            await waitFor(() => expect(result.current.status).toBe('locked'));

            rerender(next);

            expect(result.current.status).toBe('loading');
            await waitFor(() =>
                expect(result.current.response).toEqual({ value: 3 }),
            );
            expect(result.current.status).toBe('ready');
        },
    );

    it('reports any other failure as failed, not as locked', async () => {
        request.mockImplementationOnce(() =>
            Promise.resolve({ status: 'failed' }),
        );
        const { result } = renderHook(() => useVisualizationData('/u', {}));

        await waitFor(() => expect(result.current.status).toBe('failed'));
    });
});

/*
 | A view built from several fetches shows the one that most needs the
 | person: a locked fetch over a failed one, a failed one over one still
 | loading, and ready only when every fetch is.
 */
describe('worst', () => {
    it.each([
        [[], 'ready'],
        [['ready', 'ready'], 'ready'],
        [['ready', 'loading'], 'loading'],
        [['loading', 'failed'], 'failed'],
        [['failed', 'loading'], 'failed'],
        [['failed', 'locked'], 'locked'],
        [['locked', 'loading'], 'locked'],
        [['ready', 'locked', 'failed', 'loading'], 'locked'],
    ] as const)('picks %j as %s', (statuses, expected) => {
        expect(worst(...statuses)).toBe(expected);
    });
});
