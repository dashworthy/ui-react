/* eslint-disable @typescript-eslint/no-explicit-any */
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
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
