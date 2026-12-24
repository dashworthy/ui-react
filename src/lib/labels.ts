/**
 * A component's words: each one `given` holds, and its default (the English) for each it leaves out or gives as
 * undefined. Only the defaults' own keys are read.
 */
export function withDefaults<T extends object>(defaults: T, given: Partial<T> | undefined): T {
    const words = { ...defaults };

    for (const key of Object.keys(defaults) as (keyof T)[]) {
        const word = given?.[key];

        if (word !== undefined) {
            words[key] = word as T[keyof T];
        }
    }

    return words;
}
