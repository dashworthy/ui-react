import { Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { CONTROL_FOCUS } from '../../lib/grid/control-styles';
import { GRID_SEARCH_MAX_LENGTH, searchTextOf } from '../../lib/grid/filter-set-ownership';

/** How long the quick search waits after the last key before it sends what was typed. */
export const GRID_SEARCH_DEBOUNCE_MS = 300;

export type GridSearchInputProps = {
    /** The box's accessible name. */
    label: string;
    placeholder?: string;
    /** The search the grid holds now, which the box shows when it changes from outside, as a view applied does. */
    value: string;
    /** Sends a search: after a pause in typing, or at once when cleared. */
    onSearch: (text: string) => void;
};

/**
 * The quick search box of a page grid's toolbar. What is typed is sent once
 * the typing pauses for GRID_SEARCH_DEBOUNCE_MS, and the clear button and
 * Escape clear it at once. The box keeps what is being typed, and takes the
 * grid's search when it changes from outside, as when a saved view is
 * applied. It holds at most GRID_SEARCH_MAX_LENGTH characters.
 */
export function GridSearchInput({ label, placeholder, value, onSearch }: GridSearchInputProps) {
    const input = useRef<HTMLInputElement>(null);
    const [text, setText] = useState(value);
    // The search this box sent last, so the grid's echo of it is not taken as a change from outside.
    const sent = useRef(value);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const stop = () => {
        if (timer.current !== null) {
            clearTimeout(timer.current);
            timer.current = null;
        }
    };

    const send = (next: string) => {
        stop();
        sent.current = searchTextOf(next);
        onSearch(next);
    };

    useEffect(() => {
        if (value === sent.current) {
            return;
        }

        // Changed from outside, as by a view: what was being typed gives way to it.
        stop();
        sent.current = value;
        setText(value);
    }, [value]);

    // Nothing is sent once the grid is gone.
    useEffect(() => stop, []);

    const change = (next: string) => {
        setText(next);
        stop();
        timer.current = setTimeout(() => send(next), GRID_SEARCH_DEBOUNCE_MS);
    };

    const clear = () => {
        setText('');
        send('');
    };

    const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Escape' && text !== '') {
            // The browser's own clearing of a search box would send the text again first.
            event.preventDefault();
            clear();
        }
    };

    return (
        <div className="relative w-full sm:w-64">
            <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-muted-foreground">
                <Search className="size-4" aria-hidden="true" />
            </span>
            <input
                ref={input}
                type="search"
                aria-label={label}
                placeholder={placeholder ?? label}
                maxLength={GRID_SEARCH_MAX_LENGTH}
                autoComplete="off"
                spellCheck={false}
                value={text}
                onChange={(event) => change(event.target.value)}
                onKeyDown={keyDown}
                className={`h-8 w-full min-w-0 appearance-none rounded-md border-solid [border-width:1px] border-control bg-background pr-8 pl-8 text-sm text-foreground placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none ${CONTROL_FOCUS}`}
            />
            {text !== '' && (
                <span className="absolute inset-y-0 right-1 flex items-center">
                    <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => {
                            clear();
                            input.current?.focus();
                        }}
                        className={`inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground ${CONTROL_FOCUS}`}
                    >
                        <X className="size-4" aria-hidden="true" />
                    </button>
                </span>
            )}
        </div>
    );
}
