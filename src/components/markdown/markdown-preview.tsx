import { ImageOff } from 'lucide-react';
import { createContext, useContext, useMemo } from 'react';
import type { MouseEvent } from 'react';
import Markdown from 'react-markdown';
import type { Components, ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { withDefaults } from '../../lib/labels';
import { cn } from '../../lib/utils';
import { HighlightedCode } from '../docs/highlighted-code';
import { PREVIEW_LABELS, PreviewWords } from './preview-words';
import type { MarkdownPreviewLabels } from './preview-words';
import { MermaidDiagram } from './mermaid-diagram';

export type { MarkdownPreviewLabels } from './preview-words';

export type MarkdownPreviewProps = {
    /** The markdown, as saved. It is shown, never changed. */
    markdown: string;
    /** Names the preview for a screen reader, such as "Instructions, version 4". */
    'aria-label'?: string;
    /** The id of an element that names the preview. */
    'aria-labelledby'?: string;
    /**
     * The origins, such as `https://cdn.example.com`, whose images are shown.
     * An image with a relative address, which is the page's own site, is
     * always shown; one with an absolute address is shown when its origin is
     * listed, the page's own too, and otherwise shows as a link with its alt
     * text and host, and is not fetched. Default none.
     */
    imageOrigins?: readonly string[];
    /** The words the preview writes itself; each one left out is the English. */
    labels?: Partial<MarkdownPreviewLabels>;
    className?: string;
};

/** Origins as `URL.origin` writes them, so `https://cdn.example/` matches `https://cdn.example`; anything else is left out. */
function originsOf(list: readonly string[]): Set<string> {
    return new Set(
        list.flatMap((origin) => {
            try {
                return [new URL(origin).origin];
            } catch {
                return [];
            }
        }),
    );
}

/** Two bases no address is on: against each, a relative address takes the base's origin, and an absolute one keeps its own. */
const BASES = ['https://a.relative.invalid/', 'https://b.relative.invalid/'] as const;

/**
 * Where an image at `src` would load from: `here` for a relative address,
 * which is the page's own site, another site's URL for an absolute address,
 * or null for an address that is none (an empty one, as markdown leaves an
 * unsafe address). It reads no window, so the server and the browser draw an
 * image the same: an absolute address of the page's own site is shown when
 * its origin is in `imageOrigins`, like any other. The URL parser decides
 * what is relative, so `//host` and `\\host` are not.
 */
function imageFrom(src: string): 'here' | URL | null {
    if (!src) {
        return null;
    }

    try {
        const [a, b] = BASES.map((base) => new URL(src, base));

        return a.origin === b.origin ? a : 'here';
    } catch {
        return null;
    }
}

/** Whether what is drawn is inside a link, where an image that is not shown must not be another link. */
const InLink = createContext(false);

/**
 * An image, shown lazily and with no referrer when its address is relative
 * or its origin is in `origins`. Any other is not fetched: it shows its alt
 * text and host, as a link to it, or as text in a link it is already in,
 * such as a CI badge. An address that is none shows as the alt text alone.
 */
function Image({ src, alt, title, origins }: { src?: string | Blob; alt?: string; title?: string; origins: Set<string> }) {
    const inLink = useContext(InLink);
    const words = useContext(PreviewWords);
    const address = typeof src === 'string' ? src : '';
    const from = imageFrom(address);

    if (from === null) {
        return <span>{alt}</span>;
    }

    if (from === 'here' || origins.has(from.origin)) {
        return <img src={address} alt={alt} title={title} loading="lazy" referrerPolicy="no-referrer" className="inline-block h-auto max-w-full" />;
    }

    const shown = (
        <>
            <ImageOff aria-hidden="true" className="size-3.5 shrink-0" />
            {alt || words.image} <span className="text-muted-foreground">({from.host})</span>
        </>
    );
    const note = words.imageNotLoaded(from.host);

    return inLink ? (
        <span title={note} className="inline-flex items-center gap-1">
            {shown}
        </span>
    ) : (
        <a href={address} target="_blank" rel="noopener noreferrer" title={note} className="inline-flex items-center gap-1 text-code-key underline underline-offset-2">
            {shown}
        </a>
    );
}

/**
 * Follows a link within the preview, such as a footnote's, in place: it
 * scrolls to its target in the preview the link is in, as the page's own
 * #fragment would find the first preview's, or none in a shadow root. A
 * note's link back takes the focus, so Enter goes back. A link whose target
 * is not in the preview is left to the browser.
 */
function followInPreview(event: MouseEvent<HTMLAnchorElement>) {
    const href = event.currentTarget.getAttribute('href') ?? '';
    const preview = event.currentTarget.closest('[data-slot="markdown-preview"]');
    let id: string;

    try {
        id = decodeURIComponent(href.slice(1));
    } catch {
        return;
    }

    const target = preview && [...preview.querySelectorAll('[id]')].find((element) => element.id === id);

    if (!target || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
    }

    event.preventDefault();
    target.scrollIntoView?.({ block: 'nearest' });
    (target.matches('a[href]') ? (target as HTMLElement) : target.querySelector<HTMLElement>('a[href]'))?.focus({ preventScroll: true });
}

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
    // The footnotes' heading is for a screen reader only, as GitHub has it.
    h2: ({ node: _node, className, ...props }) => <h2 {...props} className={cn('mt-6 text-lg font-semibold first:mt-0', className)} />,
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
    // A link to another page opens in a new tab, as leaving the page would lose what is being written, and never
    // gives it the page. A link within the preview, such as a footnote's, scrolls there.
    a: ({ node: _node, href, children, ...props }) =>
        href?.startsWith('#') ? (
            <a {...props} href={href} onClick={followInPreview} className="text-code-key underline underline-offset-2">
                <InLink value>{children}</InLink>
            </a>
        ) : (
            <a {...props} href={href} target="_blank" rel="noopener noreferrer" className="text-code-key underline underline-offset-2">
                <InLink value>{children}</InLink>
            </a>
        ),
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

const NO_ORIGINS: readonly string[] = [];

/**
 * Saved markdown, drawn read-only as GitHub-flavoured markdown: tables,
 * task lists, strikethrough and links, code blocks coloured by Shiki, and
 * ```mermaid blocks drawn as diagrams. HTML in the markdown is shown as
 * text, never run, and links to anything but http(s), mailto, irc and xmpp
 * lose their address. An image with an absolute address is shown only from
 * `imageOrigins`.
 */
export function MarkdownPreview({ markdown, imageOrigins = NO_ORIGINS, labels, className, ...aria }: MarkdownPreviewProps) {
    const words = withDefaults(PREVIEW_LABELS, labels);
    // The list's text, so a new array of the same origins on each render keeps the same components.
    const originsKey = imageOrigins.join('\n');
    const drawn = useMemo<Components>(() => {
        const origins = originsOf(originsKey ? originsKey.split('\n') : []);

        return { ...components, img: ({ node: _node, src, alt, title }) => <Image src={src} alt={alt} title={title} origins={origins} /> };
    }, [originsKey]);

    return (
        <div
            {...aria}
            // A name needs a role to go on: a named preview is a region.
            role={aria['aria-label'] || aria['aria-labelledby'] ? 'region' : undefined}
            data-slot="markdown-preview"
            className={cn('text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]', className)}>
            <PreviewWords value={words}>
                <Markdown
                    remarkPlugins={remarkPlugins}
                    remarkRehypeOptions={{
                        footnoteLabel: words.footnotes,
                        // remark-rehype counts references from 0, and a reference's citations from 1.
                        footnoteBackLabel: (reference, citation) => words.backToReference(reference + 1, citation),
                    }}
                    components={drawn}
                >
                    {markdown}
                </Markdown>
            </PreviewWords>
        </div>
    );
}
