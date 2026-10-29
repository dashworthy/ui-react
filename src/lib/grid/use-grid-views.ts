import { useEffect, useEffectEvent, useState } from 'react';
import {
    isSameViewState,
    sortDatagridViews,
    VIEWS_LIST_TIMEOUT_MS,
} from './datagrid-views';
import type {
    DatagridView,
    DatagridViewRoutes,
    GridViewState,
} from './datagrid-views';
import {
    nameResultOf,
    notifyOutcomeFailure,
    useUiAdapter,
} from '../../adapter';
import type { NameResult, Route } from '../../adapter';

/**
 * Where a page grid's saved views stand: `loading` while the list is in
 * flight (the toolbar shows, the data request waits), `ready` once listed,
 * `off` for a grid without views or whose list failed or timed out.
 */
export type ViewsStatus = 'loading' | 'ready' | 'off';

type Options = {
    /** The grid's views routes; null for a grid without saved views, where every action does nothing. */
    routes: DatagridViewRoutes | null;
    /** The state the grid opened with (the page's own setup), which it is dirty against until a view is applied. */
    initialState: GridViewState;
    /** The state the grid shows now. */
    currentState: GridViewState;
    /**
     * Lays a view (null: the page's own setup) over the grid and answers the
     * state the grid then shows.
     */
    applyView: (view: DatagridView | null) => GridViewState;
};

/**
 * The saved views of one page grid: which one is applied, whether the grid
 * has drifted from it, and the actions on it. Saving is explicit; nothing
 * here writes until the person asks.
 *
 * It lists the views once per list url, applying the actor's default unless
 * the person has already changed the grid while the list loaded: their change
 * is kept, on Default, marked dirty. A list that fails or takes longer than
 * VIEWS_LIST_TIMEOUT_MS leaves the grid without a picker, and a late answer
 * is ignored. A list refused for want of a fresh confirmation (423) is a
 * failed list too: it is sent with `confirmsLocally`, so it never sends the page
 * to the confirm page, and the grid's own data request shows the locked state.
 * Each write resolves its route url when it is sent, so its
 * tenant comes from the address at that moment. The list url is built while
 * rendering, so under the React Compiler it is fixed for the hook's mount
 * (see installTenantUrlDefaults).
 *
 * Every write goes through the adapter's `request` and works on the view that is
 * applied, or on the grid as it stands. A failure leaves the list as it was
 * and is shown: a name form gets a NameResult with the server's message about
 * the name, and anything else is notified, with the server's validation
 * message when it gave one.
 */
export function useGridViews({
    routes,
    initialState,
    currentState,
    applyView,
}: Options) {
    const { request, notifyFailure } = useUiAdapter();
    const [pendingWrites, setPendingWrites] = useState(0);
    const [status, setStatus] = useState<ViewsStatus>(
        routes ? 'loading' : 'off',
    );
    const [views, setViews] = useState<DatagridView[]>([]);
    const [activeViewId, setActiveViewId] = useState<number | null>(null);
    const [baseline, setBaseline] = useState(initialState);

    const activeView = views.find((view) => view.id === activeViewId) ?? null;
    const isDirty = !isSameViewState(currentState, baseline);
    const listUrl = routes ? routes().url : null;

    const select = (view: DatagridView | null) => {
        setActiveViewId(view?.id ?? null);
        setBaseline(applyView(view));
    };

    /** Takes the listed views and applies the actor's default, if they have one. */
    const onListed = useEffectEvent((listed: DatagridView[]) => {
        const sorted = sortDatagridViews(listed);
        const defaultView = sorted.find((view) => view.is_default) ?? null;

        setViews(sorted);

        if (defaultView && !isDirty) {
            select(defaultView);
        }

        setStatus('ready');
    });

    /*
     | `settled` alone decides what an answer does: the abort just stops a
     | list that is no longer wanted.
     */
    useEffect(() => {
        if (listUrl === null) {
            return;
        }

        let settled = false;
        const controller = new AbortController();
        const giveUp = () => {
            if (!settled) {
                settled = true;
                setStatus('off');
            }
        };
        const timeout = window.setTimeout(() => {
            giveUp();
            controller.abort();
        }, VIEWS_LIST_TIMEOUT_MS);

        void request<{ data: DatagridView[] }>(
            { url: listUrl, method: 'get' },
            undefined,
            { confirmsLocally: true, signal: controller.signal },
        ).then((outcome) => {
            if (settled) {
                return;
            }

            if (outcome.status !== 'ok') {
                giveUp();

                return;
            }

            settled = true;
            window.clearTimeout(timeout);
            onListed(outcome.data.data);
        });

        return () => {
            settled = true;
            window.clearTimeout(timeout);
            controller.abort();
        };
    }, [listUrl, request]);

    const replace = (saved: DatagridView) =>
        setViews((previous) =>
            sortDatagridViews(
                previous.map((view) => (view.id === saved.id ? saved : view)),
            ),
        );

    /** A bodiless write sends `{}`, so an earlier request's body never leaks into it. */
    const write = async (route: Route, body: object) => {
        setPendingWrites((count) => count + 1);

        try {
            return await request<{ data: DatagridView } | null>(route, body);
        } finally {
            setPendingWrites((count) => count - 1);
        }
    };

    const toastFailure = (
        outcome: Parameters<typeof notifyOutcomeFailure>[0],
        failure: string,
    ) => notifyOutcomeFailure(outcome, failure, notifyFailure);

    const save = async () => {
        if (!routes || !activeView) {
            return;
        }

        const state = currentState;
        const outcome = await write(
            routes.update({ view: activeView.id }),
            state,
        );

        if (outcome.status === 'ok' && outcome.data) {
            replace(outcome.data.data);
            setBaseline(state);
        }

        toastFailure(outcome, "Couldn't save the view.");
    };

    const saveAs = async (name: string): Promise<NameResult> => {
        if (!routes) {
            return { saved: false, nameError: null };
        }

        const state = currentState;
        const outcome = await write(routes.store(), { name, ...state });

        if (outcome.status === 'ok' && outcome.data) {
            const created = outcome.data.data;

            setViews((previous) => sortDatagridViews([...previous, created]));
            setActiveViewId(created.id);
            setBaseline(state);
        }

        return nameResultOf(outcome, "Couldn't save the view.", notifyFailure);
    };

    const rename = async (name: string): Promise<NameResult> => {
        if (!routes || !activeView) {
            return { saved: false, nameError: null };
        }

        const outcome = await write(routes.update({ view: activeView.id }), {
            name,
        });

        if (outcome.status === 'ok' && outcome.data) {
            replace(outcome.data.data);
        }

        return nameResultOf(outcome, "Couldn't rename the view.", notifyFailure);
    };

    const remove = async () => {
        if (!routes || !activeView) {
            return;
        }

        const outcome = await write(
            routes.destroy({ view: activeView.id }),
            {},
        );

        if (outcome.status === 'ok') {
            setViews((previous) =>
                previous.filter((view) => view.id !== activeView.id),
            );
            select(null);
        }

        toastFailure(outcome, "Couldn't delete the view.");
    };

    const makeDefault = async () => {
        if (!routes || !activeView) {
            return;
        }

        const outcome = await write(
            routes.default({ view: activeView.id }),
            {},
        );

        if (outcome.status === 'ok' && outcome.data) {
            const saved = outcome.data.data;

            // The server keeps one default per grid; mirror that here.
            setViews((previous) =>
                sortDatagridViews(
                    previous.map((view) =>
                        view.id === saved.id
                            ? saved
                            : { ...view, is_default: false },
                    ),
                ),
            );
        }

        toastFailure(outcome, "Couldn't make the view the default.");
    };

    const clearDefault = async () => {
        if (!routes || !activeView) {
            return;
        }

        const outcome = await write(
            routes.clearDefault({ view: activeView.id }),
            {},
        );

        if (outcome.status === 'ok' && outcome.data) {
            replace(outcome.data.data);
        }

        toastFailure(outcome, "Couldn't clear the default view.");
    };

    return {
        status,
        views,
        activeView,
        isDirty,
        busy: pendingWrites > 0,
        select,
        reset: () => setBaseline(applyView(activeView)),
        save,
        saveAs,
        rename,
        remove,
        makeDefault,
        clearDefault,
    };
}

export type GridViews = ReturnType<typeof useGridViews>;
