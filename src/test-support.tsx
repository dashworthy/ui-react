/* eslint-disable @typescript-eslint/no-explicit-any */
import { act, getConfig, render } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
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
