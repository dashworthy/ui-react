import { useEffect, useSyncExternalStore } from 'react';
import type { ThemedToken } from '@shikijs/core';

import { highlight } from '../../lib/docs/highlight';
import { cn } from '../../lib/utils';

/*
 * The code Shiki has coloured, by language and code, newest last: a block
 * mounted again, such as by a card that changes mode, shows in colour at
 * once. The server keeps none, so its HTML and the first render in the
 * browser are both plain.
 */
const coloured = new Map<string, ThemedToken[][]>();
const KEEP = 200;
const listeners = new Set<() => void>();

function keep(key: string, tokens: ThemedToken[][]): void {
    coloured.delete(key);
    coloured.set(key, tokens);

    if (coloured.size > KEEP) {
        const [oldest] = coloured.keys();

        if (oldest !== undefined) {
            coloured.delete(oldest);
        }
    }

    for (const listener of listeners) {
        listener();
    }
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);

    return () => {
        listeners.delete(listener);
    };
}

/**
 * A <pre> of code, shown plain at once and coloured by Shiki when it loads.
 * Lines may end in `\n`, `\r\n` or `\r`.
 */
export function HighlightedCode({
    code,
    lang,
    className,
}: {
    code: string;
    lang: string;
    className?: string;
}) {
    const text = code.replace(/\r\n?/g, '\n');
    const key = `${lang}\u0000${text}`;
    const tokens = useSyncExternalStore(
        subscribe,
        () => coloured.get(key) ?? null,
        () => null,
    );

    useEffect(() => {
        if (coloured.has(key)) {
            return;
        }

        highlight(text, lang)
            .then((found) => {
                if (found) {
                    keep(key, found);
                }
            })
            .catch(() => {
                // Plain text is fine if highlighting fails.
            });
    }, [key, text, lang]);

    return (
        <pre
            className={cn(
                'overflow-x-auto font-mono text-[13px] leading-[1.75] text-slate-200',
                // A drawn scrollbar, which stays in view: an overlay one shows only while
                // the reader scrolls, so a line cut at the edge would look whole.
                '[&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-500',
                className,
            )}
        >
            <code>
                {tokens
                    ? tokens.map((line, n) => (
                          <span key={n} className="block min-h-[1lh]">
                              {line.map((token, t) => (
                                  <span
                                      key={t}
                                      style={{
                                          color: token.color,
                                          fontStyle:
                                              (token.fontStyle ?? 0) & 1
                                                  ? 'italic'
                                                  : undefined,
                                          fontWeight:
                                              (token.fontStyle ?? 0) & 2
                                                  ? 600
                                                  : undefined,
                                      }}
                                  >
                                      {token.content}
                                  </span>
                              ))}
                          </span>
                      ))
                    : text}
            </code>
        </pre>
    );
}
