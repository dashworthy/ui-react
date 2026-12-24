/// <reference types="vite/client" />

import { composeStories } from '@storybook/react-vite';
import type { Meta, StoryFn } from '@storybook/react-vite';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { allAnswered } from '../.storybook/fake-adapter';
import { renderStory } from './test-support';

type StoryModule = Record<string, StoryFn> & { default: Meta };

// Every stories module Storybook loads: .storybook/main.ts takes ../src/**/*.stories.@(ts|tsx).
const modules = import.meta.glob<StoryModule>('./**/*.stories.{ts,tsx}', { eager: true });

afterEach(cleanup);

// Each story is unmounted before its fake adapter answers (see renderStory). The file waits for those
// answers, so that none is given once its page has gone, where setting state throws for want of window.
afterAll(allAnswered);

describe.each(Object.entries(modules))('%s', (_path, module) => {
  const stories = Object.entries(composeStories(module));
  // A story tagged '!test' loses Storybook's 'test' tag: it stays out of test runs, such as one too big for jsdom.
  const kept = stories.filter(([, Story]) => Story.tags.includes('test'));
  const left = stories.filter(([, Story]) => !Story.tags.includes('test'));

  it.each(kept)('renders %s', async (_name, Story) => {
    await renderStory(Story);

    expect(document.body.innerHTML).not.toBe('');
  });

  if (left.length > 0) {
    it.skip.each(left)('renders %s (tagged !test)', () => {});
  }
});
