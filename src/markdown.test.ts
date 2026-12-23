import { describe, expect, it } from 'vitest';
import * as api from './markdown';

describe('the markdown entry', () => {
    it('exports the editor and the preview, and nothing else', () => {
        expect(Object.keys(api).sort()).toEqual(['MarkdownEditor', 'MarkdownPreview']);
    });
});
