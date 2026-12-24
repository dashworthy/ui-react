import { TriangleAlert } from 'lucide-react';
import { useContext, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { cachedMermaid, isDark, keepMermaid, mermaidKey, RENDER_TIME_LIMIT, renderMermaid, watchClasses } from '../../lib/markdown/mermaid';
import type { MermaidFailure, MermaidResult } from '../../lib/markdown/mermaid';
import { PreviewWords } from './preview-words';
import type { MarkdownPreviewLabels } from './preview-words';

/** Whether the element is on a dark page, kept up to date; null until it has mounted. */
function useDark(ref: RefObject<HTMLElement | null>): boolean | null {
    const [dark, setDark] = useState<boolean | null>(null);

    useEffect(() => {
        const element = ref.current;

        if (!element) {
            return;
        }

        const check = () => setDark(isDark(element));

        check();

        return watchClasses(element, check);
    }, [ref]);

    return dark;
}

/** Why a diagram could not be drawn, in the preview's words, when the words are its own. */
function why(reason: MermaidFailure, words: MarkdownPreviewLabels): string {
    return reason === 'diagramTookTooLong' ? words.diagramTookTooLong(RENDER_TIME_LIMIT / 1000) : words[reason];
}

/**
 * A ```mermaid block of the preview, drawn as a diagram. Mermaid loads the
 * first time a block is drawn, and lays the diagram out in a frame of its
 * own that can load nothing. While it draws, the block's source shows.
 * A diagram mermaid could not load or start, or that took too long, is
 * tried again the next time it is shown; one that fails to parse is not.
 * The SVG is shown in the preview, in a shadow root too, where the style
 * mermaid puts in it, scoped to its id, draws it.
 * A diagram that cannot be drawn shows why, in place of the diagram, with
 * its source, and the rest of the preview is drawn as before. It is drawn
 * again in the dark theme when the page turns dark, and back.
 */
export function MermaidDiagram({ source }: { source: string }) {
    const ref = useRef<HTMLDivElement>(null);
    const words = useContext(PreviewWords);
    const dark = useDark(ref);
    const key = dark === null ? null : mermaidKey(source, dark);
    const [result, setResult] = useState<{ key: string; value: MermaidResult } | null>(null);
    const shown = key === null ? undefined : result?.key === key ? result.value : cachedMermaid(key);

    useEffect(() => {
        const element = ref.current;

        if (key === null || dark === null || !element || cachedMermaid(key)) {
            return;
        }

        let live = true;

        void renderMermaid(source, dark, element.ownerDocument, element.clientWidth).then((value) => {
            // A diagram that did not load or took too long is tried again when it is next shown.
            if (!('retry' in value)) {
                keepMermaid(key, value);
            }

            if (live) {
                setResult({ key, value });
            }
        });

        return () => {
            live = false;
        };
    }, [key, source, dark]);

    return (
        <div ref={ref} data-mermaid={shown === undefined ? 'drawing' : 'svg' in shown ? 'drawn' : 'failed'} className="mt-3 first:mt-0">
            {shown !== undefined && 'svg' in shown ? (
                <div
                    className="flex justify-center overflow-x-auto rounded-md border-solid [border-width:1px] border-border p-3"
                    // Mermaid's SVG, laid out in the frame and cleaned by renderMermaid: labels are SVG text, and it holds no link, image, form control, script, handler or CSS that loads from elsewhere.
                    dangerouslySetInnerHTML={{ __html: shown.svg }}
                />
            ) : shown !== undefined ? (
                <div className="rounded-md border-solid [border-width:1px] border-destructive-foreground p-3">
                    <p className="flex items-center gap-2 text-sm font-medium text-destructive-foreground">
                        <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
                        {words.diagramFailed}
                    </p>
                    <p className="mt-1 font-mono text-xs whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
                        {shown.reason ? why(shown.reason, words) : shown.error}
                    </p>
                    <pre className="mt-2 overflow-x-auto rounded-sm bg-muted px-3 py-2 font-mono text-xs text-foreground">
                        <code>{source}</code>
                    </pre>
                </div>
            ) : (
                <pre aria-busy="true" className="overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs text-muted-foreground">
                    <code>{source}</code>
                </pre>
            )}
        </div>
    );
}
