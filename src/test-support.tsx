/* eslint-disable @typescript-eslint/no-explicit-any */
import { act, fireEvent, getConfig, render } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { UiAdapterProvider } from './adapter';
import type {
    RequestOptions,
    RequestOutcome,
    Route,
    UiAdapter,
} from './adapter';
import { TooltipProvider } from './components/tooltip';

/** What a test's `request` stand-in may answer; the data's type is the test's business. */
type RequestStandIn = (
    route: Route,
    body?: object,
    options?: RequestOptions,
) => Promise<RequestOutcome<any>>;

export type TestAdapter = Omit<
    UiAdapter,
    'request' | 'confirm' | 'notifyFailure'
> & {
    request: Mock<RequestStandIn>;
    confirm: { available: boolean; open: Mock<() => void> };
    notifyFailure: Mock<UiAdapter['notifyFailure']>;
};

/**
 * An adapter for tests: `request` is a mock that answers `failed` unless the
 * test passes its own stand-in, timezone is UTC, there is no confirm page,
 * and `notifyFailure` is a mock to assert on.
 */
export function testAdapter({
    request = () => Promise.resolve({ status: 'failed' }),
    timezone = 'UTC',
}: { request?: RequestStandIn; timezone?: string } = {}): TestAdapter {
    return {
        request: vi.fn(request),
        timezone,
        confirm: { available: false, open: vi.fn() },
        notifyFailure: vi.fn(),
    };
}

/** A `renderHook`/`render` wrapper that supplies `adapter`. */
export function adapterWrapper(adapter: UiAdapter) {
    return function AdapterWrapper({ children }: { children: ReactNode }) {
        return (
            <UiAdapterProvider adapter={adapter}>{children}</UiAdapterProvider>
        );
    };
}

/** Renders `ui` under `adapter` (a fresh test adapter by default) and a TooltipProvider. */
export function renderWithAdapter(
    ui: ReactNode,
    adapter: UiAdapter = testAdapter(),
) {
    return render(
        <UiAdapterProvider adapter={adapter}>
            <TooltipProvider>{ui}</TooltipProvider>
        </UiAdapterProvider>,
    );
}

/** Renders `ui` inside a TooltipProvider, as the host app supplies one globally. */
export function renderWithTooltips(ui: ReactNode) {
    return render(<TooltipProvider>{ui}</TooltipProvider>);
}

/** A story from `composeStories`: a component, with the story's play function if it has one. */
export type ComposedStory = ComponentType & {
    play?: (context: { canvasElement: HTMLElement }) => unknown;
};

/**
 * Renders a composed story, then runs its play function, as
 * `src/stories.test.tsx` does for every story. The play runs through Testing
 * Library's async wrapper, as `waitFor` and user-event do: React's act
 * environment is off while it runs, and the wrapper lets pending work settle
 * before it returns. A play that clicks or focuses through the DOM, not
 * through Testing Library, then updates state without an act warning, and a
 * play that waits for a later update still sees it. Wrapping the play in
 * `act` instead would hold every update until the play ended.
 *
 * A story with a play needs real timers, or fake ones made with
 * `vi.useFakeTimers({ shouldAdvanceTime: true })`: the wrapper waits on a
 * `setTimeout(0)`, which it advances only under Jest's fake timers, so under
 * Vitest's it never returns.
 *
 * A story with no play settles inside an async `act`. Under real timers it
 * waits there for one zero-delay timer, so an update the story makes after
 * mount in a microtask or in a zero-delay timer, and the updates those cause
 * in effects, land inside act and log no warning. Under fake timers that
 * timer would never fire, so the `act` is empty, and covers an update the
 * story makes in a microtask after mount. Neither covers a later timer, such
 * as the fake adapter's answer after its 150 ms latency:
 * `src/stories.test.tsx` unmounts each story before that fires, and waits
 * for those answers (`allAnswered`) once it has drawn every story.
 */
export async function renderStory(Story: ComposedStory) {
    const result = render(<Story />);
    const { play } = Story;

    if (play) {
        await getConfig().asyncWrapper(async () => {
            await play({ canvasElement: result.container });
        });
    } else if (vi.isFakeTimers()) {
        await act(async () => {});
    } else {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
    }

    return result;
}

/**
 * Gives a closing dialog an exit animation named `exit`, as the theme's fade
 * does in a browser, so Radix keeps its content mounted, closed, while it
 * fades out. jsdom computes the style afresh as `data-state` changes, as a
 * browser does, but runs no animation, so the fade lasts until the test ends
 * it with an `animationend` on the content, as on a machine too busy to draw
 * it. Returns what removes the style.
 */
export function holdFadeOut(): () => void {
    const style = document.createElement('style');

    style.textContent = '[role="dialog"][data-state="closed"] { animation-name: exit; }';
    document.head.append(style);

    return () => style.remove();
}

/**
 * Gives a closing dialog's overlay an exit animation named `exit` too, as
 * `holdFadeOut` does its content, so the test ends each fade on its own with
 * `endFadeOut`, in the order the theme's durations end them: Dialog's overlay
 * fades out in 150 ms and its content in 200 ms, so the overlay goes first.
 * Without it, a closing overlay, which jsdom gives no animation, unmounts at
 * once. The overlay is what Radix draws in the body beside the dialog with a
 * state of its own: Dialog's, Sheet's and DocsSearch's alike. Returns what
 * removes the style.
 */
export function holdOverlayFadeOut(): () => void {
    const style = document.createElement('style');

    style.textContent = 'body > [data-state="closed"]:not([role="dialog"]) { animation-name: exit; }';
    document.head.append(style);

    return () => style.remove();
}

/**
 * Ends the fade `holdFadeOut` or `holdOverlayFadeOut` holds on `element`, as
 * the browser does when its animation ends: Radix unmounts it. jsdom has no
 * AnimationEvent, so the event carries the animation's name by hand.
 */
export function endFadeOut(element: Element) {
    fireEvent(element, Object.assign(new Event('animationend', { bubbles: true }), { animationName: 'exit' }));
}

/**
 * Renders a click's updates before the document's own click listeners run,
 * as a browser does for a click a person makes: it runs microtasks, where
 * React renders the update a click handler made, between one listener and
 * the next. jsdom, as a browser does for a click a script dispatches, runs
 * them only once every listener is done. A listener on the body, which hears
 * the click after React's root and before the document, renders the update
 * there. Returns what removes it.
 */
export function renderBetweenClickListeners(): () => void {
    const render = () => flushSync(() => {});

    document.body.addEventListener('click', render);

    return () => document.body.removeEventListener('click', render);
}
