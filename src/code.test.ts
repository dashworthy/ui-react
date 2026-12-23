import { describe, expect, it } from 'vitest';
import * as api from './code';

describe('the code entry', () => {
    it('exports the view and the tokenizers, and nothing else', () => {
        expect(Object.keys(api).sort()).toEqual(['CodeView', 'tokenizePlain', 'tokenizeYaml']);
        expect(api.tokenizeYaml('a: 1')[0][0]).toEqual({ kind: 'key', text: 'a' });
    });
});
