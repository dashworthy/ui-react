import { describe, expect, it } from 'vitest';
import { rejectionFieldMessage, rejectionMessage } from './rejection-message';

const FALLBACK = "That didn't work. Try again.";

describe('rejectionMessage', () => {
    it("reads an Error's message or a string, and falls back for anything else", () => {
        expect(rejectionMessage(new Error('Version 7 is already published.'), FALLBACK)).toBe(
            'Version 7 is already published.',
        );
        expect(rejectionMessage('Someone published first.', FALLBACK)).toBe('Someone published first.');
        expect(rejectionMessage(new Error('   '), FALLBACK)).toBe(FALLBACK);
        expect(rejectionMessage({ status: 500 }, FALLBACK)).toBe(FALLBACK);
        expect(rejectionMessage(undefined, FALLBACK)).toBe(FALLBACK);
    });

    it.each([
        ['an object', { text: 'The server failed.' }],
        ['null', null],
        ['a number', 500],
    ])('falls back, without throwing, when an Error carries %s as its message', (_, message) => {
        // As `Object.assign(new Error(), json)` gives, for a JSON body with a `message` that is not a string.
        const rejection = Object.assign(new Error(), { message });

        expect(rejectionMessage(rejection, FALLBACK)).toBe(FALLBACK);
    });

    it("reads a plain object's own message, as a Laravel 422 body carries it", () => {
        const body = {
            message: 'Version 2 is no longer the published version.',
            errors: { from: ['Version 2 is no longer the published version.'] },
        };

        expect(rejectionMessage(body, FALLBACK)).toBe('Version 2 is no longer the published version.');
        expect(rejectionMessage({ message: '  ' }, FALLBACK)).toBe(FALLBACK);
        expect(rejectionMessage({ message: { text: 'No.' } }, FALLBACK)).toBe(FALLBACK);
        // Only its own: not one it inherits, nor one on an object that is not plain.
        expect(rejectionMessage(Object.create({ message: 'Inherited.' }), FALLBACK)).toBe(FALLBACK);
        expect(rejectionMessage(new (class Response { message = 'A class.'; })(), FALLBACK)).toBe(FALLBACK);
    });

    it('falls back, without throwing, when reading the rejection throws', () => {
        const getter = new Error();
        Object.defineProperty(getter, 'message', {
            get() {
                throw new Error('No.');
            },
        });
        const proxy = new Proxy(
            {},
            {
                getPrototypeOf() {
                    throw new Error('No.');
                },
            },
        );

        expect(rejectionMessage(getter, FALLBACK)).toBe(FALLBACK);
        expect(rejectionMessage(proxy, FALLBACK)).toBe(FALLBACK);
    });
});

describe('rejectionFieldMessage', () => {
    it("reads a field's message from an Inertia errors bag", () => {
        expect(rejectionFieldMessage({ reason: 'The reason must be at least 20 characters.' }, 'reason')).toBe(
            'The reason must be at least 20 characters.',
        );
    });

    it("reads a field's first message from a Laravel validation body", () => {
        const body = {
            message: 'The reason must be at least 20 characters.',
            errors: { reason: ['The reason must be at least 20 characters.', 'The reason must say why.'] },
        };

        expect(rejectionFieldMessage(body, 'reason')).toBe('The reason must be at least 20 characters.');
    });

    it('reads nothing from a rejection with no message for the field', () => {
        expect(rejectionFieldMessage({ title: 'The title is required.' }, 'reason')).toBeNull();
        expect(rejectionFieldMessage({ errors: { reason: ['   '] } }, 'reason')).toBeNull();
        expect(rejectionFieldMessage({ errors: { reason: [42] } }, 'reason')).toBeNull();
        expect(rejectionFieldMessage({ status: 500 }, 'reason')).toBeNull();
        expect(rejectionFieldMessage(new Error('Request failed with status code 422'), 'reason')).toBeNull();
        expect(rejectionFieldMessage('The reason is too short.', 'reason')).toBeNull();
        expect(rejectionFieldMessage(null, 'reason')).toBeNull();
    });

    it("reads no field from an Error's own properties, only from its errors bag", () => {
        const error = Object.assign(new Error('Request failed'), { reason: 'Not a field message.' });
        const withBag = Object.assign(new Error('Request failed'), { errors: { reason: 'The reason is too short.' } });

        expect(rejectionFieldMessage(error, 'reason')).toBeNull();
        expect(rejectionFieldMessage(withBag, 'reason')).toBe('The reason is too short.');
    });

    it('reads only own properties, so a polluted prototype adds no message', () => {
        const prototype = Object.prototype as Record<string, unknown>;

        prototype.reason = 'Polluted.';
        prototype.errors = { reason: 'Polluted.' };

        try {
            expect(rejectionFieldMessage({}, 'reason')).toBeNull();
            expect(rejectionFieldMessage({ errors: {} }, 'reason')).toBeNull();
            expect(rejectionFieldMessage({ status: 422 }, 'reason')).toBeNull();
        } finally {
            delete prototype.reason;
            delete prototype.errors;
        }

        // JSON's `__proto__` key, copied with Object.assign, sets the prototype rather than a property.
        const copied = Object.assign({}, JSON.parse('{"__proto__":{"errors":{"reason":"From the prototype."}}}'));

        expect(rejectionFieldMessage(copied, 'reason')).toBeNull();
    });

    it('reads nothing, without throwing, when reading the rejection throws', () => {
        const rejection = {};
        Object.defineProperty(rejection, 'errors', {
            get() {
                throw new Error('No.');
            },
        });

        expect(rejectionFieldMessage(rejection, 'reason')).toBeNull();
    });
});
