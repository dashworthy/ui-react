/** A non-blank string, or null. */
const words = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value : null);

/**
 * What a rejected promise says: an `Error`'s message or a string, as a host
 * rejects with to explain itself; otherwise `fallback`, for a rejection that
 * carries no words, such as a failed request's response. It never throws,
 * even for a message that is not a string or a property that throws when read.
 */
export function rejectionMessage(rejection: unknown, fallback: string): string {
    try {
        if (rejection instanceof Error) {
            return words(rejection.message) ?? fallback;
        }

        return words(rejection) ?? fallback;
    } catch {
        return fallback;
    }
}

/**
 * The message a rejection carries for one field, as a validation failure
 * gives it: Inertia's errors bag (`{ reason: '…' }`, as `onError` passes it),
 * or an object whose `errors` holds it, as a Laravel validation response's
 * body does (`{ message, errors: { reason: ['…'] } }`, the first message
 * taken). Null when it carries none. It never throws.
 */
export function rejectionFieldMessage(rejection: unknown, field: string): string | null {
    try {
        if (typeof rejection !== 'object' || rejection === null) {
            return null;
        }

        const errors: unknown = (rejection as { errors?: unknown }).errors;
        const prototype = Object.getPrototypeOf(rejection);
        // A plain object is itself a bag, as Inertia's is; an Error's own properties are not.
        const bag =
            typeof errors === 'object' && errors !== null
                ? errors
                : prototype === Object.prototype || prototype === null
                  ? rejection
                  : null;

        if (bag === null) {
            return null;
        }

        const message: unknown = (bag as Record<string, unknown>)[field];

        if (Array.isArray(message)) {
            return message.map(words).find((found) => found !== null) ?? null;
        }

        return words(message);
    } catch {
        return null;
    }
}
