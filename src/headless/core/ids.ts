let counter = 0;

/** Client-only id generator. Uses Web Crypto when present, else a monotonic fallback. */
export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  counter += 1;
  return `vr-${counter.toString(36)}-${Math.trunc(performance.now?.() ?? 0).toString(36)}`;
}
