import { ChevronRight, File } from 'lucide-react';
import { useEffect, useId } from 'react';
import type { ComponentType } from 'react';

import { FOCUS } from '../../lib/docs/tokens';
import { isKeptOpen, sidebarKey, useClosedOn, useOpenGroups } from '../../lib/docs/sidebar-state';
import { cn } from '../../lib/utils';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../collapsible';
import { DocsLink } from './docs-router';

export * from '../../lib/docs/sidebar-state';

/** A page in the docs sidebar. */
export type DocsNavItem = {
    /** The page's slug, such as `getting-started`, which picks its icon. */
    slug: string;
    title: string;
    url: string;
    /** Whether this is the page being read. */
    current: boolean;
    /** Whether to mark the page new, such as a page that changed in this version. */
    new?: boolean;
};

/** A group of pages in the docs sidebar, such as "Get started". */
export type DocsNavGroup = {
    title: string;
    /** Whether the current page is in this group, so the sidebar opens it on load. */
    current: boolean;
    items: DocsNavItem[];
};

/** A page's icon in the sidebar, such as a lucide-react icon. */
export type DocsPageIcon = ComponentType<{
    className?: string;
    strokeWidth?: number;
    'aria-hidden'?: boolean | 'true' | 'false';
}>;

export type DocsSidebarProps = {
    navigation: DocsNavGroup[];
    /** The docs version, which keeps its own open and closed groups. */
    version: string;
    /** The site's name, such as `loom`, when it shares its origin with another site's docs. */
    site?: string;
    /** Each page's icon, by slug. A page without one shows a plain page. */
    icons?: Record<string, DocsPageIcon>;
    /** Called when the reader follows a link, such as to close the mobile menu. */
    onNavigate?: () => void;
};

/** A small square in the accent colour, beside a page marked new. */
function Marker({ className }: { className?: string }) {
    return <span aria-hidden="true" className={cn('inline-block size-2 bg-docs-accent', className)} />;
}

/**
 * The docs sidebar: each group as a heading that opens and closes its pages,
 * with the group's page count beside it. Every group starts open; a group
 * the reader closes stays closed for this version, except the current
 * page's group, which opens on each new page. Every copy of the sidebar on
 * the page follows the reader's choices. Each page shows its icon from
 * `icons`, or a plain page for a slug without one. The header's search
 * finds pages, so the sidebar has no filter of its own.
 */
export function DocsSidebar({ navigation, version, site, icons = {}, onNavigate }: DocsSidebarProps) {
    const key = sidebarKey(version, site);
    const [remembered, remember] = useOpenGroups(key);
    const current = navigation.flatMap((group) => group.items).find((item) => item.current)?.url;
    // The page on which the reader closed its own group, in every copy; any other page opens its group again.
    const [closedOn, setClosedOn] = useClosedOn(key);

    useEffect(() => {
        if (closedOn !== null && closedOn !== current) {
            setClosedOn(null);
        }
    }, [closedOn, current, setClosedOn]);

    const listId = useId();

    const isOpen = (group: DocsNavGroup): boolean =>
        group.current ? closedOn !== current : isKeptOpen(remembered, group.title);

    const toggle = (group: DocsNavGroup, open: boolean) => {
        if (group.current) {
            setClosedOn(open ? null : (current ?? null));
        }

        remember(group.title, open);
    };

    return (
        <nav aria-label="Docs" className="not-prose text-sm">
            <div className="flex flex-col gap-1">
                {navigation.map((group, index) => (
                    <Collapsible
                        key={group.title}
                        open={isOpen(group)}
                        onOpenChange={(open) => toggle(group, open)}
                    >
                        <h2 className="relative">
                            <CollapsibleTrigger
                                aria-controls={`${listId}-group-${index}`}
                                className={cn(
                                    'group/trigger flex w-full items-center justify-between gap-2 rounded-[2px] py-1.5 text-left font-mono text-[11px] tracking-wide text-slate-600 uppercase transition-[color,background-color,border-color] hover:text-docs-ink data-[state=open]:text-docs-ink',
                                    // Inside its edge, as a sidebar that scrolls clips what is outside it.
                                    FOCUS.ring,
                                    'focus-visible:-outline-offset-2',
                                )}
                            >
                                <span className="pr-6">{group.title}</span>
                                <ChevronRight
                                    aria-hidden="true"
                                    className="size-3.5 flex-none text-slate-500 transition-transform group-data-[state=open]/trigger:rotate-90 motion-reduce:transition-none"
                                />
                            </CollapsibleTrigger>
                            {/* Outside the button, so its name stays the group's title; clicks pass through to it. */}
                            <span
                                aria-hidden="true"
                                className="pointer-events-none absolute top-1/2 right-5 [translate:0_-50%] font-mono text-[11px] leading-4 text-slate-500 tabular-nums"
                            >
                                {group.items.length}
                            </span>
                        </h2>
                        {/* Kept in the page while closed, only hidden, so crawlers and readers without JavaScript find every page. */}
                        <CollapsibleContent
                            forceMount
                            asChild
                            id={`${listId}-group-${index}`}
                            hidden={!isOpen(group)}
                        >
                            <ul className="mt-0.5 mb-2 [border-left-style:solid] [border-left-width:1px] border-docs-line data-[state=closed]:hidden">
                                {group.items.map((item) => {
                                    // Only the host's own entry: a slug such as "constructor" must not read Object.prototype's.
                                    const Icon = Object.hasOwn(icons, item.slug) ? icons[item.slug] : File;

                                    return (
                                        <li key={item.url} className={cn(item.new && 'relative')}>
                                            <DocsLink
                                                href={item.url}
                                                onClick={onNavigate}
                                                aria-current={item.current ? 'page' : undefined}
                                                className={cn(
                                                    '-ml-px flex items-start gap-2 [border-left-style:solid] [border-left-width:1px] py-1 pl-3.5 leading-5 transition-[color,background-color,border-color]',
                                                    FOCUS.ring,
                                                    'focus-visible:-outline-offset-2',
                                                    item.current
                                                        ? 'border-docs-accent font-medium text-docs-accent'
                                                        : 'border-transparent text-docs-body hover:border-slate-400 hover:text-docs-ink',
                                                    item.new && 'pr-12',
                                                )}
                                            >
                                                <Icon
                                                    aria-hidden="true"
                                                    strokeWidth={1.75}
                                                    className={cn(
                                                        'mt-[3px] size-3.5 flex-none',
                                                        item.current ? 'text-docs-accent' : 'text-slate-500',
                                                    )}
                                                />
                                                {item.title}
                                            </DocsLink>
                                            {/* Outside the link, so its name stays the page's title; read after it. */}
                                            {item.new && (
                                                <span className="pointer-events-none absolute top-[9px] right-0 flex items-center gap-1.5 font-mono text-[10px] leading-none tracking-wide text-docs-accent uppercase">
                                                    <Marker className="size-1.5" />
                                                    New
                                                </span>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        </CollapsibleContent>
                    </Collapsible>
                ))}
            </div>
        </nav>
    );
}
