import { describe, expect, it } from 'vitest';

import { specLines } from './spec-lines';

describe('specLines', () => {
    it('splits off the caption, comments and blank lines', () => {
        expect(specLines('caption: a review flow\n# the stages\nplan -> build\n\n  build -> end  \n')).toEqual({
            caption: 'a review flow',
            lines: ['plan -> build', '  build -> end'],
        });
    });

    it('has no caption when the spec names none', () => {
        expect(specLines('plan -> build').caption).toBeNull();
    });
});
