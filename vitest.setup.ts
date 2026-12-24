import '@testing-library/jest-dom/vitest';
import { setProjectAnnotations } from '@storybook/react-vite';
import { configure } from '@testing-library/react';

import preview from './.storybook/preview';

setProjectAnnotations(preview);

// findBy* and waitFor give up after 1s by default, and a busy machine passed that on a grid test, as it
// would pass any bound by the wall clock short of the 120s test timeout. So they wait until 20s before
// that timeout: only an element that never comes takes that long, and it then fails with their own
// message, not vitest's timeout. No test relies on one of them giving up sooner.
configure({ asyncUtilTimeout: 100_000 });

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

window.matchMedia ??= (query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;

Element.prototype.scrollIntoView ??= () => {};
Element.prototype.hasPointerCapture ??= () => false;

/*
 | jsdom 29 and later computes `display: inline` for a span, where the jsdom this suite ran on computed
 | none. dom-accessibility-api then joins an inline element's name to the text next to it with no space,
 | and trims the element's own edge spaces first, so `<span class="sr-only">Publish </span>version`
 | is named "Publishversion". A browser keeps that space, as the one the tests were written for does.
 | Report an inline element as having no `display`, which is how jsdom reported every span before.
 */
const computedStyle = window.getComputedStyle.bind(window);

window.getComputedStyle = ((element: Element, pseudo?: string | null) => {
  const style = computedStyle(element, pseudo);

  return new Proxy(style, {
    get: (target, key) => {
      if (key === 'getPropertyValue') {
        return (name: string) => {
          const value = target.getPropertyValue(name);

          return name === 'display' && value === 'inline' ? '' : value;
        };
      }

      const value = Reflect.get(target, key, target);

      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}) as typeof window.getComputedStyle;
globalThis.getComputedStyle = window.getComputedStyle;

// jsdom lays nothing out, and has no Range rects. CodeMirror (the markdown editor) measures its text with a range's
// client rects after each update, and the missing method throws outside the test, so an empty list stands in.
// getBoundingClientRect stays missing: the code view reads its absence as jsdom, and measures nothing.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
