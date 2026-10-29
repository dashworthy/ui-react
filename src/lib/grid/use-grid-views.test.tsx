import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestOptions, RequestOutcome, Route } from '../../adapter';
import { adapterWrapper, testAdapter } from '../../test-support';
import type { TestAdapter } from '../../test-support';
import { VIEWS_LIST_TIMEOUT_MS } from './datagrid-views';
import type {
    DatagridView,
    DatagridViewRoutes,
    GridViewState,
} from './datagrid-views';
import { useGridViews } from './use-grid-views';

const base = '/t/acme/grids/tenant-users/views';
const state: GridViewState = {
    filter_sets: [],
    sorts: [],
    visibility: [],
    page_size: 25,
};
const mine: DatagridView = {
    id: 4,
    grid_key: 'grids.tenant-users',
    name: 'Mine',
    filter_sets: [],
    sorts: [],
    visibility: [],
    page_size: 25,
    is_default: true,
    updated_at: null,
};

/**
 * Stands in for the Wayfinder views routes: like them, each call reads the
 * tenant from the address at that moment.
 */
function viewsUrl(): string {
    const tenant = window.location.pathname.split('/')[2];

    return `/t/${tenant}/grids/tenant-users/views`;
}

const tenantUsersViews: DatagridViewRoutes = Object.assign(
    () => ({ url: viewsUrl(), method: 'get' as const }),
    {
        store: () => ({ url: viewsUrl(), method: 'post' as const }),
        update: ({ view }: { view: number }) => ({
            url: `${viewsUrl()}/${view}`,
            method: 'patch' as const,
        }),
        destroy: ({ view }: { view: number }) => ({
            url: `${viewsUrl()}/${view}`,
            method: 'delete' as const,
        }),
        default: ({ view }: { view: number }) => ({
            url: `${viewsUrl()}/${view}/default`,
            method: 'put' as const,
        }),
        clearDefault: ({ view }: { view: number }) => ({
            url: `${viewsUrl()}/${view}/default`,
            method: 'delete' as const,
        }),
    },
);

let adapter: TestAdapter;
let request: TestAdapter['request'];

type RequestCall = [Route, object | undefined, RequestOptions | undefined];

const requestCalls = () => request.mock.calls as unknown as RequestCall[];

function render(routes: DatagridViewRoutes | null = tenantUsersViews) {
    const applyView = vi.fn(() => state);

    return {
        applyView,
        ...renderHook(
            () =>
                useGridViews({
                    routes,
                    initialState: state,
                    currentState: state,
                    applyView,
                }),
            { wrapper: adapterWrapper(adapter) },
        ),
    };
}

beforeEach(() => {
    window.history.replaceState(null, '', '/t/acme/members');
    adapter = testAdapter();
    request = adapter.request;
    request.mockImplementation(((route: Route) =>
        Promise.resolve(
            route.method === 'get'
                ? { status: 'ok', data: { data: [mine] } }
                : {
                      status: 'ok',
                      data: { data: { ...mine, name: 'Renamed' } },
                  },
        )) as never);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('useGridViews', () => {
    it('lists the views, applies the default and is ready', async () => {
        const { result, applyView } = render();

        expect(result.current.status).toBe('loading');
        await waitFor(() => expect(result.current.status).toBe('ready'));
        expect(requestCalls()[0]).toEqual([
            { method: 'get', url: base },
            undefined,
            expect.objectContaining({ confirmsLocally: true }),
        ]);
        expect(applyView).toHaveBeenCalledWith(mine);
        expect(result.current.activeView?.id).toBe(4);
    });

    it('is off, asking nothing, without routes', () => {
        const { result } = render(null);

        expect(result.current.status).toBe('off');
        expect(request).not.toHaveBeenCalled();
    });

    it('is off when the list fails', async () => {
        request.mockResolvedValueOnce({ status: 'failed' });
        const { result } = render();

        await waitFor(() => expect(result.current.status).toBe('off'));
    });

    it('gives up after the timeout, aborts the list and ignores a late answer', async () => {
        vi.useFakeTimers();
        let release!: (outcome: RequestOutcome<unknown>) => void;
        request.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    release = resolve;
                }),
        );
        const { result, applyView } = render();

        act(() => {
            vi.advanceTimersByTime(VIEWS_LIST_TIMEOUT_MS);
        });

        expect(result.current.status).toBe('off');
        expect(requestCalls()[0][2]?.signal?.aborted).toBe(true);

        await act(async () =>
            release({ status: 'ok', data: { data: [mine] } }),
        );

        expect(result.current.status).toBe('off');
        expect(applyView).not.toHaveBeenCalled();
    });

    it('renames with a PATCH of the name alone', async () => {
        const { result } = render();
        await waitFor(() => expect(result.current.status).toBe('ready'));

        let outcome;
        await act(async () => {
            outcome = await result.current.rename('Renamed');
        });

        const [patch, body] = requestCalls().at(-1)!;
        expect(outcome).toEqual({ saved: true });
        expect(patch).toEqual({ method: 'patch', url: `${base}/4` });
        expect(body).toEqual({ name: 'Renamed' });
        expect(result.current.views[0].name).toBe('Renamed');
    });

    it('answers a 422 about the name to the form, notifying nothing', async () => {
        const { result } = render();
        await waitFor(() => expect(result.current.status).toBe('ready'));
        request.mockResolvedValueOnce({
            status: 'invalid',
            errors: { name: 'Taken.' },
        });

        let outcome;
        await act(async () => {
            outcome = await result.current.saveAs('Mine');
        });

        expect(outcome).toEqual({ saved: false, nameError: 'Taken.' });
        expect(adapter.notifyFailure).not.toHaveBeenCalled();
    });

    it('sends make-default as a PUT and clear-default as a DELETE on /default', async () => {
        const { result } = render();
        await waitFor(() => expect(result.current.status).toBe('ready'));

        await act(async () => {
            await result.current.makeDefault();
            await result.current.clearDefault();
        });

        const calls = requestCalls().map(
            ([route]) => `${route.method} ${route.url}`,
        );
        expect(calls).toContain(`put ${base}/4/default`);
        expect(calls).toContain(`delete ${base}/4/default`);
    });

    /*
     | Only the writes are pinned: the list url is built while rendering, so
     | under the React Compiler it is fixed for the hook's mount, which Vitest
     | (no compiler) cannot show.
     */
    it('resolves each write url when it is sent, from the address at that moment', async () => {
        const { result } = render();
        await waitFor(() => expect(result.current.status).toBe('ready'));
        window.history.replaceState(null, '', '/t/globex/members');
        const moved = '/t/globex/grids/tenant-users/views';

        await act(async () => {
            await result.current.save();
            await result.current.saveAs('Copy');
            await result.current.rename('Renamed');
            await result.current.makeDefault();
            await result.current.clearDefault();
            await result.current.remove();
        });

        const writes = requestCalls()
            .map(([route]) => `${route.method} ${route.url}`)
            .filter((call) => !call.startsWith('get '));
        expect(writes).toEqual([
            `patch ${moved}/4`,
            `post ${moved}`,
            `patch ${moved}/4`,
            `put ${moved}/4/default`,
            `delete ${moved}/4/default`,
            `delete ${moved}/4`,
        ]);
    });

    it('notifies a failed delete and keeps the list', async () => {
        const { result } = render();
        await waitFor(() => expect(result.current.status).toBe('ready'));
        request.mockResolvedValueOnce({ status: 'failed' });

        await act(async () => {
            await result.current.remove();
        });

        expect(adapter.notifyFailure).toHaveBeenCalledWith(
            "Couldn't delete the view.",
            undefined,
        );
        expect(result.current.views).toHaveLength(1);
    });
});
