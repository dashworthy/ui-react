import Markdown from 'react-markdown';
import type { Components, ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { cn } from '../../lib/utils';
import { HighlightedCode } from '../docs/highlighted-code';
import { MermaidDiagram } from './mermaid-diagram';

export type MarkdownPreviewProps = {
    /** The markdown, as saved. It is shown, never changed. */
    markdown: string;
    /** Names the preview for a screen reader, such as "Instructions, version 4". */
    'aria-label'?: string;
    /** The id of an element that names the preview. */
    'aria-labelledby'?: string;
    className?: string;
};

/** A fenced block's language and code, read from the `<code>` in the `<pre>` markdown turned it into. */
function blockOf(node: ExtraProps['node']): { lang: string; code: string } {
    const code = node?.children.find((child) => child.type === 'element' && child.tagName === 'code');
    const element = code?.type === 'element' ? code : undefined;
    const classes = Array.isArray(element?.properties.className) ? element.properties.className.map(String) : [];
    const lang = classes.find((name) => name.startsWith('language-'))?.slice('language-'.length) ?? '';
    const text = (element?.children ?? []).map((child) => (child.type === 'text' ? child.value : '')).join('');

    return { lang, code: text.replace(/\n$/, '') };
}

/*
 * Each element markdown draws, with its own classes: no Typography plugin,
 * and no Tailwind class that reads a --tw-* variable, so the preview draws
 * the same in a shadow root.
 */
const components: Components = {
    h1: ({ node: _node, ...props }) => <h1 {...props} className="mt-6 text-xl font-semibold first:mt-0" />,
    h2: ({ node: _node, ...props }) => <h2 {...props} className="mt-6 text-lg font-semibold first:mt-0" />,
    h3: ({ node: _node, ...props }) => <h3 {...props} className="mt-5 text-base font-semibold first:mt-0" />,
    h4: ({ node: _node, ...props }) => <h4 {...props} className="mt-4 text-sm font-semibold first:mt-0" />,
    h5: ({ node: _node, ...props }) => <h5 {...props} className="mt-4 text-sm font-semibold first:mt-0" />,
    h6: ({ node: _node, ...props }) => <h6 {...props} className="mt-4 text-sm font-semibold text-muted-foreground first:mt-0" />,
    p: ({ node: _node, ...props }) => <p {...props} className="mt-3 first:mt-0" />,
    ul: ({ node: _node, ...props }) => <ul {...props} className="mt-3 list-disc pl-6 first:mt-0" />,
    ol: ({ node: _node, ...props }) => <ol {...props} className="mt-3 list-decimal pl-6 first:mt-0" />,
    // A task item has its box in place of the bullet, as GitHub draws it; the list's other items keep theirs.
    li: ({ node: _node, className, ...props }) => (
        <li {...props} className={cn('mt-1 [&>ol]:mt-1 [&>p]:mt-1 [&>ul]:mt-1', className === 'task-list-item' && 'list-none')} />
    ),
    input: ({ node: _node, ...props }) => <input {...props} className="-ml-5 mr-1.5 align-middle" />,
    blockquote: ({ node: _node, ...props }) => (
        <blockquote
            {...props}
            className="mt-3 [border-left-style:solid] [border-left-width:3px] border-border pl-3 text-muted-foreground first:mt-0"
        />
    ),
    hr: ({ node: _node, ...props }) => <hr {...props} className="my-4 [border-top-style:solid] [border-top-width:1px] border-border" />,
    // Links open in a new tab, as leaving the page would lose what is being written, and never give it the page.
    a: ({ node: _node, ...props }) => (
        <a {...props} target="_blank" rel="noopener noreferrer" className="text-code-key underline underline-offset-2" />
    ),
    img: ({ node: _node, ...props }) => <img {...props} loading="lazy" referrerPolicy="no-referrer" className="inline-block h-auto max-w-full" />,
    code: ({ node: _node, ...props }) => <code {...props} className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.85em]" />,
    pre: ({ node }) => {
        const { lang, code } = blockOf(node);

        if (lang === 'mermaid') {
            return <MermaidDiagram source={code} />;
        }

        return (
            <div
                data-lang={lang || undefined}
                className="mt-3 overflow-hidden rounded-md border-solid [border-width:1px] border-border bg-docs-terminal first:mt-0"
            >
                <HighlightedCode code={code} lang={lang} className="px-4 py-3" />
            </div>
        );
    },
    table: ({ node: _node, ...props }) => (
        <div className="mt-3 overflow-x-auto first:mt-0">
            <table {...props} className="w-full border-collapse text-left" />
        </div>
    ),
    th: ({ node: _node, ...props }) => (
        <th {...props} className="border-solid [border-width:1px] border-border bg-muted px-3 py-1.5 font-semibold" />
    ),
    td: ({ node: _node, ...props }) => <td {...props} className="border-solid [border-width:1px] border-border px-3 py-1.5" />,
};

const remarkPlugins = [remarkGfm];

/**
 * Saved markdown, drawn read-only as GitHub-flavoured markdown: tables,
 * task lists, strikethrough and links, code blocks coloured by Shiki, and
 * ```mermaid blocks drawn as diagrams. HTML in the markdown is shown as
 * text, never run, and links to anything but http(s), mailto, irc and xmpp
 * lose their address.
 */
export function MarkdownPreview({ markdown, className, ...aria }: MarkdownPreviewProps) {
    return (
        <div
            {...aria}
            // A name needs a role to go on: a named preview is a region.
            role={aria['aria-label'] || aria['aria-labelledby'] ? 'region' : undefined}
            data-slot="markdown-preview"
            className={cn('text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]', className)}>
            <Markdown remarkPlugins={remarkPlugins} components={components}>
                {markdown}
            </Markdown>
        </div>
    );
}
