import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

/** The window the select opens in, and the size of its open menu. */
const WINDOW = { width: 1200, height: 800 };
const MENU = { width: 140, height: 150 };

/**
 * Lays the page out as a browser would, as jsdom lays out nothing: the window is WINDOW, the trigger is a 120 by
 * 32 box whose top is at `triggerTop`, and the open menu is MENU.
 */
function layOut(triggerTop: number): void {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(WINDOW.width);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(WINDOW.height);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        if (this.matches('[data-slot=select-trigger]')) {
            return new DOMRect(1000, triggerTop, 120, 32);
        }

        return new DOMRect(0, 0, 0, 0);
    });

    const isMenu = (element: HTMLElement): boolean => element.hasAttribute('data-radix-popper-content-wrapper');

    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
        return isMenu(this) ? MENU.width : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return isMenu(this) ? MENU.height : 0;
    });
}

function OpenSelect() {
    return (
        <Select defaultOpen defaultValue="25">
            <SelectTrigger aria-label="Rows per page">
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {['10', '25', '50', '100'].map((size) => (
                    <SelectItem key={size} value={size}>
                        {size} per page
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

describe('Select', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('opens its menu below the trigger when the menu fits there', async () => {
        layOut(100);

        render(<OpenSelect />);

        await waitFor(() => expect(screen.getByRole('listbox')).toHaveAttribute('data-side', 'bottom'));
    });

    /*
     * A grid's rows-per-page select sits at the foot of the window. Opened downward, its menu had only the few pixels
     * below the trigger and drew as a sliver at the window's edge.
     */
    it('opens its menu above the trigger when the menu does not fit below it', async () => {
        layOut(WINDOW.height - 40);

        render(<OpenSelect />);

        await waitFor(() => expect(screen.getByRole('listbox')).toHaveAttribute('data-side', 'top'));
    });
});
