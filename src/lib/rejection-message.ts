/**
 * What a rejected promise says: an `Error`'s message or a string, as a host
 * rejects with to explain itself; otherwise `fallback`, for a rejection that
 * carries no words, such as a failed request's response.
 */
export function rejectionMessage(rejection: unknown, fallback: string): string {
    if (rejection instanceof Error && rejection.message.trim() !== '') {
        return rejection.message;
    }

    return typeof rejection === 'string' && rejection.trim() !== '' ? rejection : fallback;
}
