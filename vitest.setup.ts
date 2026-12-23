import '@testing-library/jest-dom/vitest';
import { setProjectAnnotations } from '@storybook/react-vite';
import { configure } from '@testing-library/react';

import preview from './.storybook/preview';

setProjectAnnotations(preview);

// findBy* and waitFor give up after 1s by default, well inside the 20s test timeout, and a
// busy machine passed that 1s on a grid test. No test relies on one of them failing at 1s.
configure({ asyncUtilTimeout: 5000 });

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

// jsdom lays nothing out, and has no Range rects. CodeMirror (the markdown editor) measures its text with a range's
// client rects after each update, and the missing method throws outside the test, so an empty list stands in.
// getBoundingClientRect stays missing: the code view reads its absence as jsdom, and measures nothing.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
