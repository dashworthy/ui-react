/** A non-blank string, or null. */
const words = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value : null);

/** Whether a value is a plain object, as JSON gives: an Inertia errors bag or a response's body, not an `Error`. */
const isPlain = (value: object) => {
    const prototype = Object.getPrototypeOf(value);

    return prototype === Object.prototype || prototype === null;
};

/** An object's own property, never one it inherits, so a polluted prototype adds nothing. */
const own = (value: object, key: string): unknown => (Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined);

/**
 * What a rejected promise says: an `Error`'s message, a string, or a plain
 * object's own `message`, where a Laravel 422's body puts its first error;
 * otherwise `fallback`, for a rejection that carries no words, such as a
 * failed request's response. It never throws, even for a message that is
 * not a string or a property that throws when read.
 */
export function rejectionMessage(rejection: unknown, fallback: string): string {
    try {
        if (rejection instanceof Error) {
            return words(rejection.message) ?? fallback;
        }

        if (typeof rejection === 'object' && rejection !== null) {
            return isPlain(rejection) ? (words(own(rejection, 'message')) ?? fallback) : fallback;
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
 * taken). Only own properties count. Null when it carries none. It never throws.
 */
export function rejectionFieldMessage(rejection: unknown, field: string): string | null {
    try {
        if (typeof rejection !== 'object' || rejection === null) {
            return null;
        }

        const errors = own(rejection, 'errors');
        // A plain object is itself a bag, as Inertia's is; an Error's own properties are not.
        const bag = typeof errors === 'object' && errors !== null ? errors : isPlain(rejection) ? rejection : null;

        if (bag === null) {
            return null;
        }

        const message = own(bag, field);

        if (Array.isArray(message)) {
            return message.map(words).find((found) => found !== null) ?? null;
        }

        return words(message);
    } catch {
        return null;
    }
}
