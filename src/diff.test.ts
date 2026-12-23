import { describe, expect, it } from 'vitest';
import * as api from './diff';

describe('the diff entry', () => {
    it('exports the view the width below which it shows one column, and the diff functions, and nothing else', () => {
        expect(Object.keys(api).sort()).toEqual(['DiffView', 'SPLIT_MIN_WIDTH', 'diffLines', 'diffSequence', 'diffWords', 'foldUnchanged', 'markChangedWords', 'pairChanges']);
        expect(api.diffLines('a\n', 'b\n')).toMatchObject({ added: 1, removed: 1 });
    });
});
