import { useEffect, useState } from 'react';
import type { ThemedToken } from 'shiki/core';

import { highlight } from '../../lib/docs/highlight';
import { cn } from '../../lib/utils';

/**
 * A <pre> of code, shown plain at once and coloured by Shiki when it loads.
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
    const [result, setResult] = useState<{
        key: string;
        tokens: ThemedToken[][];
    } | null>(null);
    const key = `${lang}\u0000${code}`;

    useEffect(() => {
        let live = true;

        highlight(code, lang)
            .then((tokens) => {
                if (live && tokens) {
                    setResult({ key: `${lang}\u0000${code}`, tokens });
                }
            })
            .catch(() => {
                // Plain text is fine if highlighting fails.
            });

        return () => {
            live = false;
        };
    }, [code, lang]);

    const tokens = result?.key === key ? result.tokens : null;

    return (
        <pre
            className={cn(
                'overflow-x-auto font-mono text-[13px] leading-[1.75] text-slate-200',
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
                    : code}
            </code>
        </pre>
    );
}
