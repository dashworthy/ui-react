import { useCallback, useEffect, useRef, useState } from 'react';

/** How long "Copied" (or the failure) shows before the button reads "Copy" again. */
export const COPIED_FOR_MS = 2000;

export type CopyState = 'idle' | 'copied' | 'failed';

/**
 * Copies text to the clipboard and says how it went, going back to idle after a moment. copy()
 * resolves to whether the text reached the clipboard.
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
            setState('copied');
            copied = true;
        } catch {
            setState('failed');
        }

        timer.current = setTimeout(() => setState('idle'), COPIED_FOR_MS);

        return copied;
    }, [text]);

    return { state, copy };
}
