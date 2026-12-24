import { afterEach, describe, expect, it, vi } from 'vitest';

import { RENDER_TIME_LIMIT } from './lib/markdown/mermaid';
import { FRAME_START_LIMIT } from './lib/markdown/mermaid-frame';
import { framesInJsdom } from './test-mermaid-frame';

afterEach(() => {
    vi.useRealTimers();
});

describe('framesInJsdom', () => {
    it('holds the page’s two diagram limits while it runs, so a slow machine never meets them, and leaves every other timer as it was', async () => {
        // A clock the test moves on, standing for a machine as slow as it likes.
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

        const frames = framesInJsdom();
        const fired: string[] = [];

        setTimeout(() => fired.push('render limit'), RENDER_TIME_LIMIT);
        clearTimeout(setTimeout(() => fired.push('cleared start limit'), FRAME_START_LIMIT));
        setTimeout(() => fired.push('start limit'), FRAME_START_LIMIT);
        setTimeout(() => fired.push('another timer'), 5);
        await vi.advanceTimersByTimeAsync(10 * FRAME_START_LIMIT);
        frames.stop();

        expect(fired).toEqual(['another timer']);
    });

    it('stops holding them once it stops', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        framesInJsdom().stop();

        const fired: string[] = [];

        setTimeout(() => fired.push('render limit'), RENDER_TIME_LIMIT);
        await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT);

        expect(fired).toEqual(['render limit']);
    });

    it('lets a test that fakes the page’s timers once it runs make a limit fire', async () => {
        const frames = framesInJsdom();

        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

        const fired: string[] = [];

        setTimeout(() => fired.push('start limit'), FRAME_START_LIMIT);
        await vi.advanceTimersByTimeAsync(FRAME_START_LIMIT);
        vi.useRealTimers();
        frames.stop();

        expect(fired).toEqual(['start limit']);
    });
});
