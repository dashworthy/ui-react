import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';

/** An HTTP method a route can be sent with. */
export type RouteMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

/** A url and the method to send it with; the shape Wayfinder route functions return. */
export type Route<TMethod extends RouteMethod = RouteMethod> = {
  url: string;
  method: TMethod;
};

/**
 * How a JSON request ended: its data, the server's validation messages (a
 * 422), a refusal for want of a fresh confirmation (a 423), or any other
 * failure, including a network error or an aborted request.
 */
export type RequestOutcome<T> =
  | { status: 'ok'; data: T }
  | { status: 'invalid'; errors: Record<string, string> }
  | { status: 'locked' }
  | { status: 'failed' };

export type RequestOptions = {
  /**
   * The caller shows its own "confirm to see this" state on a 423, so the
   * host must not send the whole page to its confirm page. Background reads
   * that load a visualization set it; writes the person starts leave it off.
   */
  confirmsLocally?: boolean;
  /** Aborts the request; an aborted request ends `failed`. */
  signal?: AbortSignal;
};

/**
 * What the host app supplies so these components can talk to its server
 * without knowing its router or HTTP client.
 */
export type UiAdapter = {
  /**
   * Sends `body` as JSON (none when undefined) and answers how the request
   * ended. Never throws: every failure is an outcome.
   */
  request: <T>(route: Route, body?: object, options?: RequestOptions) => Promise<RequestOutcome<T>>;
  /** The IANA timezone dates are shown and filtered in, e.g. `Europe/London`. */
  timezone: string;
  /** The host's step-up confirmation page, when the current layout has one. */
  confirm: {
    available: boolean;
    open: () => void;
  };
  /** Shows a failure the person should see, with an optional detail line. */
  notifyFailure: (message: string, detail?: string) => void;
};

const UiAdapterContext = createContext<UiAdapter | null>(null);

export function UiAdapterProvider({ adapter, children }: { adapter: UiAdapter; children: ReactNode }) {
  return <UiAdapterContext.Provider value={adapter}>{children}</UiAdapterContext.Provider>;
}

/** The host's adapter; throws outside a UiAdapterProvider so a missing provider fails loudly. */
export function useUiAdapter(): UiAdapter {
  const adapter = useContext(UiAdapterContext);

  if (adapter === null) {
    throw new Error('@dashworthy/ui-react: wrap this component in a <UiAdapterProvider>.');
  }

  return adapter;
}

/**
 * What a name form (Save view as, rename a view, create or rename a
 * dashboard) gets back: saved, or not, with the server's message about the
 * name when that was the problem. Any other failure has been notified, so the
 * form shows nothing under Name. The form closes itself when saved.
 */
export type NameResult = { saved: true } | { saved: false; nameError: string | null };

/** Notifies `failure` unless the request succeeded, with the server's first validation message as its detail. */
export function notifyOutcomeFailure(
  outcome: RequestOutcome<unknown>,
  failure: string,
  notifyFailure: UiAdapter['notifyFailure'],
): void {
  if (outcome.status === 'ok') {
    return;
  }

  const detail = outcome.status === 'invalid' ? Object.values(outcome.errors)[0] : undefined;

  notifyFailure(failure, detail || undefined);
}

/** A name form's result: a 422 about `name` goes under the field; anything else is notified. */
export function nameResultOf(
  outcome: RequestOutcome<unknown>,
  failure: string,
  notifyFailure: UiAdapter['notifyFailure'],
): NameResult {
  if (outcome.status === 'ok') {
    return { saved: true };
  }

  if (outcome.status === 'invalid' && outcome.errors.name) {
    return { saved: false, nameError: outcome.errors.name };
  }

  notifyOutcomeFailure(outcome, failure, notifyFailure);

  return { saved: false, nameError: null };
}
