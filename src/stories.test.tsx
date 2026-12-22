/// <reference types="vite/client" />

import { composeStories } from '@storybook/react-vite';
import type { Meta, StoryFn } from '@storybook/react-vite';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

type StoryModule = Record<string, StoryFn> & { default: Meta };

const modules = import.meta.glob<StoryModule>('./**/*.stories.tsx', { eager: true });

afterEach(cleanup);

describe.each(Object.entries(modules))('%s', (_path, module) => {
  const stories = Object.entries(composeStories(module));
  // A story tagged '!test' loses Storybook's 'test' tag: it stays out of test runs, such as one too big for jsdom.
  const kept = stories.filter(([, Story]) => Story.tags.includes('test'));
  const left = stories.filter(([, Story]) => !Story.tags.includes('test'));

  it.each(kept)('renders %s', async (_name, Story) => {
    const { container } = render(<Story />);

    await Story.play?.({ canvasElement: container });

    expect(document.body.innerHTML).not.toBe('');
  });

  if (left.length > 0) {
    it.skip.each(left)('renders %s (tagged !test)', () => {});
  }
});
