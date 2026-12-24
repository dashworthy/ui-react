import { describe, expect, it } from 'vitest';
import { withDefaults } from './labels';

describe('withDefaults', () => {
    const english = { compare: 'Compare', view: (number: number) => `View version ${number}` };

    it('takes each word given, and the default for each left out', () => {
        expect(withDefaults(english, { compare: 'Comparer' })).toEqual({ compare: 'Comparer', view: english.view });
    });

    it('takes the default for a word given as undefined, and for no words at all', () => {
        expect(withDefaults(english, { compare: undefined })).toEqual(english);
        expect(withDefaults(english, undefined)).toEqual(english);
    });
});
