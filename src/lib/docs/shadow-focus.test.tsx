import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { inShadow } from '../../test-shadow';
import { moveFocus, useHideOthers } from './shadow-focus';

afterEach(() => document.body.replaceChildren());

/** Three buttons in an open shadow root, where document.activeElement is the host whichever has focus. */
function buttons() {
    const { shadow, mount } = inShadow();
    const items = ['one', 'two', 'three'].map((name) => {
        const button = document.createElement('button');

        button.textContent = name;
        mount.append(button);

        return button;
    });

    return { shadow, items };
}

describe('moveFocus', () => {
    it('steps from the item that has focus in the root, not from document.activeElement', () => {
        const { shadow, items } = buttons();

        items[0].focus();

        expect(document.activeElement).toBe(shadow.host);
        expect(moveFocus(items, shadow, 'next')).toBe(items[1]);
        expect(shadow.activeElement).toBe(items[1]);
        expect(moveFocus(items, shadow, 'previous')).toBe(items[0]);
    });

    it('stays at either end, or goes round with wrap', () => {
        const { shadow, items } = buttons();

        items[2].focus();
        expect(moveFocus(items, shadow, 'next')).toBe(items[2]);
        expect(moveFocus(items, shadow, 'next', true)).toBe(items[0]);
        expect(moveFocus(items, shadow, 'previous')).toBe(items[0]);
        expect(moveFocus(items, shadow, 'previous', true)).toBe(items[2]);
    });

    it('goes to the first or the last, and from no item with focus steps on to the first and back to the last', () => {
        const { shadow, items } = buttons();

        expect(moveFocus(items, shadow, 'last')).toBe(items[2]);
        expect(moveFocus(items, shadow, 'first')).toBe(items[0]);

        items[0].blur();
        expect(moveFocus(items, shadow, 'next')).toBe(items[0]);

        items[0].blur();
        expect(moveFocus(items, shadow, 'previous')).toBe(items[2]);
        expect(moveFocus([], shadow, 'next')).toBeUndefined();
    });
});

describe('useHideOthers', () => {
    function Hider({ root, keep }: { root: ShadowRoot | null; keep: Element | null }) {
        useHideOthers(root, keep);

        return null;
    }

    it("hides the root's other children while the kept element is there, leaves one hidden already, and gives the rest back", () => {
        const { shadow } = inShadow();
        const page = document.createElement('main');
        const hidden = document.createElement('aside');
        const popup = document.createElement('div');
        const inside = document.createElement('p');

        hidden.setAttribute('aria-hidden', 'true');
        popup.append(inside);
        shadow.append(page, hidden, popup);

        const { rerender, container } = render(<Hider root={shadow} keep={inside} />);

        expect(page).toHaveAttribute('aria-hidden', 'true');
        expect(popup).not.toHaveAttribute('aria-hidden');
        // The test renders into document.body, outside the root: only the root's own children are hidden.
        expect(container).not.toHaveAttribute('aria-hidden');

        rerender(<Hider root={shadow} keep={null} />);

        expect(page).not.toHaveAttribute('aria-hidden');
        expect(hidden).toHaveAttribute('aria-hidden', 'true');
    });

    it('keeps live regions and the elements around them exposed, as Radix does, and hides what is beside them', () => {
        const { shadow } = inShadow();
        const page = document.createElement('div');
        const article = document.createElement('main');
        const polite = document.createElement('p');
        const status = document.createElement('div');
        const alert = document.createElement('div');
        const log = document.createElement('div');
        const popup = document.createElement('div');

        polite.setAttribute('aria-live', 'polite');
        status.setAttribute('role', 'status');
        alert.setAttribute('role', 'alert');
        log.setAttribute('role', 'log');
        // A live region inside the page, beside the article; the others beside the page.
        page.append(article, polite);
        shadow.append(page, status, alert, log, popup);

        const { rerender } = render(<Hider root={shadow} keep={popup} />);

        for (const live of [polite, status, alert, log]) {
            expect(live, live.outerHTML).not.toHaveAttribute('aria-hidden');
        }

        expect(page).not.toHaveAttribute('aria-hidden');
        expect(article).toHaveAttribute('aria-hidden', 'true');

        rerender(<Hider root={shadow} keep={null} />);

        expect(article).not.toHaveAttribute('aria-hidden');
        expect(shadow.querySelectorAll('[aria-hidden]')).toHaveLength(0);
    });
});
