import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

/** How long "Copied" (or the failure) shows before the button reads "Copy" again. */
export const COPIED_FOR_MS = 2000;

export type CopyState = 'idle' | 'copied' | 'failed';

/**
 * Copies text with the browser's copy command, for a page whose clipboard API refuses it: from an
 * off-screen, read-only textarea that holds it, put inside `within` (the view's own root), so it
 * sits inside any dialog's focus trap and can take focus there. A textarea turns each CR and CRLF
 * into LF, so a copy listener puts the text itself on the clipboard. Focus goes back where it was.
 * Gives back whether the text reached the clipboard: only when the command ran and its copy event
 * reached that listener, which set the data. A copy event that goes elsewhere (a focus trap kept
 * focus away, say) would copy the page's own selection, or nothing.
 */
export function copyByCommand(text: string, within?: HTMLElement | null): boolean {
    if (typeof document === 'undefined' || typeof document.execCommand !== 'function') {
        return false;
    }

    const focused = document.activeElement;
    const area = document.createElement('textarea');
    let wrote = false;
    const putText = (event: ClipboardEvent) => {
        if (event.clipboardData) {
            event.clipboardData.setData('text/plain', text);
            event.preventDefault();
            wrote = true;
        }
    };

    area.value = text;
    area.readOnly = true;
    area.tabIndex = -1;
    area.setAttribute('aria-hidden', 'true');
    area.style.cssText = 'position: fixed; top: 0; left: -10000px; width: 1px; height: 1px; opacity: 0;';
    area.addEventListener('copy', putText);
    (within ?? document.body).append(area);

    try {
        area.focus({ preventScroll: true });
        area.select();

        return document.execCommand('copy') && wrote;
    } catch {
        return false;
    } finally {
        area.removeEventListener('copy', putText);
        area.remove();

        if (focused instanceof HTMLElement) {
            focused.focus({ preventScroll: true });
        }
    }
}

/**
 * Copies text to the clipboard and says how it went, going back to idle after a moment. Where the
 * clipboard API refuses the text, it tries the browser's copy command, from inside `within`.
 * copy() resolves to whether the text reached the clipboard.
 */
export function useCopy(text: string, within?: RefObject<HTMLElement | null>): { state: CopyState; copy: () => Promise<boolean> } {
    const [state, setState] = useState<CopyState>('idle');
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    useEffect(() => () => clearTimeout(timer.current), []);

    const copy = useCallback(async () => {
        clearTimeout(timer.current);
        let copied = false;

        try {
            if (!navigator.clipboard) {
                throw new Error('No clipboard');
            }

            await navigator.clipboard.writeText(text);
            copied = true;
        } catch {
            copied = copyByCommand(text, within?.current);
        }

        setState(copied ? 'copied' : 'failed');

        timer.current = setTimeout(() => setState('idle'), COPIED_FOR_MS);

        return copied;
    }, [text, within]);

    return { state, copy };
}
