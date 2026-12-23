import { useCallback, useEffect, useRef, useState } from 'react';

/** How long "Copied" (or the failure) shows before the button reads "Copy" again. */
export const COPIED_FOR_MS = 2000;

export type CopyState = 'idle' | 'copied' | 'failed';

/**
 * Copies text with the browser's copy command, for a page whose clipboard API refuses it: from an
 * off-screen, read-only textarea that holds it. A textarea turns each CR and CRLF into LF, so a
 * copy listener puts the text itself on the clipboard. Focus goes back where it was. Gives back
 * whether the command copied.
 */
export function copyByCommand(text: string): boolean {
    if (typeof document === 'undefined' || typeof document.execCommand !== 'function') {
        return false;
    }

    const focused = document.activeElement;
    const area = document.createElement('textarea');
    const putText = (event: ClipboardEvent) => {
        if (event.clipboardData) {
            event.clipboardData.setData('text/plain', text);
            event.preventDefault();
        }
    };

    area.value = text;
    area.readOnly = true;
    area.tabIndex = -1;
    area.setAttribute('aria-hidden', 'true');
    area.style.cssText = 'position: fixed; top: 0; left: -10000px; width: 1px; height: 1px; opacity: 0;';
    area.addEventListener('copy', putText);
    document.body.append(area);

    try {
        area.focus({ preventScroll: true });
        area.select();

        return document.execCommand('copy');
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
 * clipboard API refuses the text, it tries the browser's copy command. copy() resolves to whether
 * the text reached the clipboard.
 */
export function useCopy(text: string): { state: CopyState; copy: () => Promise<boolean> } {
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
            copied = copyByCommand(text);
        }

        setState(copied ? 'copied' : 'failed');

        timer.current = setTimeout(() => setState('idle'), COPIED_FOR_MS);

        return copied;
    }, [text]);

    return { state, copy };
}
