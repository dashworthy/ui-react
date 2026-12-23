import { act } from '@testing-library/react';
import { vi } from 'vitest';

/*
 * For tests: an IntersectionObserver that reports only what a test tells it
 * to, as an element scrolls in a viewport of a given height.
 */

export type Sighting = {
    /** The share of the element in view, from 0 to 1. */
    ratio: number;
    /** The element's height in px. */
    height?: number;
    /** The viewport's height in px. */
    viewport?: number;
};

export class FakeIntersectionObserver {
    static last: FakeIntersectionObserver | undefined;

    readonly callback: IntersectionObserverCallback;
    readonly options: IntersectionObserverInit | undefined;
    readonly elements: Element[] = [];
    disconnected = false;

    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        this.callback = callback;
        this.options = options;
        FakeIntersectionObserver.last = this;
    }

    observe(element: Element): void {
        this.elements.push(element);
    }

    unobserve(): void {}

    disconnect(): void {
        this.disconnected = true;
    }

    takeRecords(): IntersectionObserverEntry[] {
        return [];
    }

    /** Reports the element at this much in view, as the browser would. */
    report({ ratio, height = 200, viewport = 800 }: Sighting): void {
        const entry = {
            isIntersecting: ratio > 0,
            intersectionRatio: ratio,
            boundingClientRect: { height } as DOMRectReadOnly,
            rootBounds: { height: viewport } as DOMRectReadOnly,
            intersectionRect: { height: height * ratio } as DOMRectReadOnly,
            target: this.elements[0],
            time: 0,
        } as IntersectionObserverEntry;

        act(() => this.callback([entry], this as unknown as IntersectionObserver));
    }
}

/** Puts the fake observer in place of the browser's; vi.unstubAllGlobals() takes it away. */
export function stubIntersectionObserver(): void {
    FakeIntersectionObserver.last = undefined;
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
}

/** The observer the code under test made last. */
export function lastObserver(): FakeIntersectionObserver {
    if (FakeIntersectionObserver.last === undefined) {
        throw new Error('No IntersectionObserver was made');
    }

    return FakeIntersectionObserver.last;
}

/** Makes `(prefers-reduced-motion: reduce)` match, or not. */
export function stubReducedMotion(reduce: boolean): void {
    vi.stubGlobal('matchMedia', (query: string) => ({
        matches: reduce && query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
    }));
}
