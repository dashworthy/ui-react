import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Command as CommandPrimitive } from 'cmdk';
import { FileText, Hash, Search, X } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, SyntheticEvent } from 'react';

import { useClosingPressGuard } from '../../lib/closing-presses';
import { DialogLayers } from '../../lib/dialog-layers';
import { moveFocus, useHideOthers } from '../../lib/docs/shadow-focus';
import { FOCUS } from '../../lib/docs/tokens';
import { cn } from '../../lib/utils';
import { useDocsRouter } from './docs-router';

/** A page the search finds, by its title and group, and its headings. */
export type DocsSearchPage = {
    title: string;
    /** The page's sidebar group, such as "Reference", which the search also matches. */
    group: string;
    url: string;
    /** The page's headings, each with its URL, such as `/docs/0.x/gates#add-a-gate-to-a-stage`. */
    headings: { title: string; url: string }[];
};

export type DocsSearchProps = {
    pages: DocsSearchPage[];
    /** The docs version the pages are in, named in the search box. */
    version: string;
    /** Whether this copy can open on ⌘K. However many copies can, one ⌘K opens one of them. */
    listen?: boolean;
    className?: string;
};

/** How much of a query the search reads: more than any title, and short enough that a pasted page cannot stall it. */
const MAX_QUERY = 200;

/**
 * Matches when every word typed is in the item's title (its keywords), so
 * results stay literal rather than fuzzy. Titles that start with the query
 * rank first. It reads the first 200 characters of a query, so each item
 * costs time in proportion to its title alone.
 */
export function docsSearchFilter(_value: string, search: string, keywords?: string[]): number {
    const text = (keywords ?? []).join(' ').toLowerCase();
    const query = search.slice(0, MAX_QUERY).toLowerCase();
    const words = [...new Set(query.split(/\s+/).filter(Boolean))];

    if (words.length === 0) {
        return 1;
    }

    if (!words.every((word) => text.includes(word))) {
        return 0;
    }

    return text.startsWith(query.trim()) ? 1 : 0.5;
}

/** A copy of the search on the page, as the ⌘K listener sees it. */
type Copy = {
    button: () => HTMLElement | null;
    isOpen: () => boolean;
    setOpen: (open: boolean) => void;
};

/*
 * The copies on the page that open on ⌘K, in the order they mounted. One
 * listener serves them all, so one ⌘K opens one dialog, as when a header
 * and a mobile menu each hold a copy and CSS hides one of them. An open
 * copy closes. Otherwise the first copy whose button is on screen opens, or
 * the first copy when none is: a button hidden by `display: none` has no box.
 */
const copies: Copy[] = [];

function onScreen(element: HTMLElement | null): boolean {
    return element !== null && element.getClientRects().length > 0;
}

function onKey(event: KeyboardEvent) {
    // A keydown can come with no key, such as the one Chrome's autofill sends.
    if (typeof event.key !== 'string' || event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey)) {
        return;
    }

    const open = copies.find((copy) => copy.isOpen());
    const copy = open ?? copies.find((each) => onScreen(each.button())) ?? copies[0];

    if (copy) {
        event.preventDefault();
        copy.setOpen(!open);
    }
}

function listenFor(copy: Copy): () => void {
    copies.push(copy);

    if (copies.length === 1) {
        window.addEventListener('keydown', onKey);
    }

    return () => {
        copies.splice(copies.indexOf(copy), 1);

        if (copies.length === 0) {
            window.removeEventListener('keydown', onKey);
        }
    };
}

/** Whether the reader is on an Apple device, whose shortcut is ⌘K rather than Ctrl K. */
function onApple(): boolean {
    const browser = navigator as Navigator & { userAgentData?: { platform?: string } };
    const platform = (browser.userAgentData?.platform || browser.platform || '').toLowerCase();

    return ['mac', 'iphone', 'ipad', 'ipod'].some((name) => platform.includes(name));
}

const unchanging = () => () => {};

const ITEM =
    'relative flex cursor-default items-center gap-2 rounded-[2px] px-2 py-2.5 text-sm text-docs-ink select-none data-[selected=true]:bg-docs-surface data-[selected=true]:outline-solid data-[selected=true]:[outline-width:2px] data-[selected=true]:-outline-offset-2 data-[selected=true]:outline-docs-accent [&_svg]:size-4 [&_svg]:shrink-0';

/**
 * Search over the page titles and headings of the current docs version.
 * Opens from its button, or with ⌘K or Ctrl+K; a page can hold several
 * copies, and one ⌘K opens one. Going to a result goes through the host's
 * router, which follows only web pages. Drawn light, in the docs colours.
 * In a shadow root, the dialog opens inside it, where the docs CSS is.
 */
export function DocsSearch({ pages, version, listen = true, className }: DocsSearchProps) {
    const [open, setOpen] = useState(false);
    const { navigate } = useDocsRouter();
    const button = useRef<HTMLButtonElement>(null);
    // The shadow root the search is in, if it is in one: the dialog opens there, where the docs CSS and the host's
    // --docs-* colours are, not in document.body.
    const [container, setContainer] = useState<ShadowRoot | null>(null);
    const opened = useRef(open);
    const input = useRef<HTMLInputElement>(null);
    // The dialog box while it is open: Radix mounts it a render after open turns true.
    const [box, setBox] = useState<HTMLDivElement | null>(null);
    // The server cannot know the reader's keys: it renders ⌘K, and the reader's own follow on hydration.
    const apple = useSyncExternalStore(unchanging, onApple, () => true);
    // The search is modal: a press on its button as it fades out opens it again, and does not close it.
    const guard = useClosingPressGuard<HTMLDivElement>(true, setBox, undefined);

    useEffect(() => {
        opened.current = open;
    }, [open]);

    useEffect(() => {
        const root = button.current?.getRootNode();

        setContainer(root instanceof ShadowRoot ? root : null);
    }, []);

    // In a shadow root, document.activeElement and the target document sees are the host, so Radix's focus trap, its
    // aria-hidden and its scroll lock cannot see into the dialog. These do their work there, reading the root.
    useHideOthers(container, box);

    useEffect(() => {
        if (!listen) {
            return;
        }

        return listenFor({ button: () => button.current, isOpen: () => opened.current, setOpen });
    }, [listen]);

    // Keeps Tab in the dialog, going round its search box and Close.
    const keepTab = (event: ReactKeyboardEvent<HTMLDivElement>) => {
        if (event.key !== 'Tab' || !container) {
            return;
        }

        event.preventDefault();
        moveFocus([...event.currentTarget.querySelectorAll<HTMLElement>('input, button')], container, event.shiftKey ? 'previous' : 'next', true);
    };
    // The list scrolls itself: its wheel and touch stop at the root, before the scroll lock on document cancels them.
    const ownScroll = container ? (event: SyntheticEvent) => event.stopPropagation() : undefined;

    const go = (url: string) => {
        setOpen(false);
        navigate(url);
    };

    return (
        <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
            <DialogPrimitive.Trigger asChild>
                <button
                    ref={button}
                    type="button"
                    aria-keyshortcuts="Meta+K Control+K"
                    className={cn(
                        'not-prose flex h-10 items-center gap-2.5 rounded-[2px] border-solid [border-width:1px] border-docs-line bg-white px-3 text-sm text-docs-body transition-[color,background-color,border-color] hover:border-docs-ink/40',
                        FOCUS.ring,
                        className,
                    )}
                >
                    <Search className="size-4" aria-hidden="true" />
                    <span className="flex-1 text-left">Search docs</span>
                    <kbd className="hidden rounded-[2px] border-solid [border-width:1px] border-docs-line bg-docs-surface px-1.5 font-mono text-[11px] text-docs-body sm:inline">
                        {apple ? '⌘K' : 'Ctrl K'}
                    </kbd>
                </button>
            </DialogPrimitive.Trigger>
            {/* One portal for the overlay and the dialog, so the overlay stays under it when it opens again once the overlay is gone. */}
            <DialogLayers container={container}>
                <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-docs-ink/30 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
                <DialogPrimitive.Content
                    ref={guard.ref}
                    onPointerDownOutside={guard.onPointerDownOutside}
                    // The search box, in every DOM: Radix's own choice compares against document.activeElement.
                    onOpenAutoFocus={(event) => {
                        event.preventDefault();
                        input.current?.focus();
                    }}
                    onKeyDown={keepTab}
                    className="not-prose fixed top-[15vh] left-1/2 z-50 w-full max-w-[calc(100%-2rem)] [translate:-50%_0] overflow-hidden rounded-[6px] border-solid [border-width:1px] border-docs-line bg-white text-docs-ink [box-shadow:0_10px_15px_-3px_rgb(0_0_0/0.1),0_4px_6px_-4px_rgb(0_0_0/0.1)] duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:max-w-xl">
                    <DialogPrimitive.Title className="sr-only">Search the docs</DialogPrimitive.Title>
                    <DialogPrimitive.Description className="sr-only">
                        {`Search page titles and headings in version ${version}`}
                    </DialogPrimitive.Description>
                    {/* The padding sits below the list, which scrolls, so a result it cuts is not cut flush at the edge. */}
                    <CommandPrimitive filter={docsSearchFilter} className="flex flex-col pb-2">
                        <div className="flex items-center gap-2 [border-bottom-style:solid] [border-bottom-width:1px] border-docs-line px-3">
                            <Search className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
                            <CommandPrimitive.Input
                                ref={input}
                                placeholder={`Search the ${version} docs…`}
                                className={cn(
                                    'h-12 w-full min-w-0 bg-transparent px-2 text-sm text-docs-ink placeholder:text-slate-500',
                                    // Inside its edge, as the dialog clips what is outside it.
                                    FOCUS.ring,
                                    'focus-visible:-outline-offset-2',
                                )}
                            />
                            <DialogPrimitive.Close
                                className={cn(
                                    'flex size-7 flex-none items-center justify-center rounded-[2px] text-slate-500 hover:text-docs-ink',
                                    FOCUS.ring,
                                )}
                            >
                                <X className="size-4" aria-hidden="true" />
                                <span className="sr-only">Close</span>
                            </DialogPrimitive.Close>
                        </div>
                        <CommandPrimitive.List onWheel={ownScroll} onTouchMove={ownScroll} className="max-h-[min(420px,60vh)] scroll-py-1 overflow-x-hidden overflow-y-auto">
                            <CommandPrimitive.Empty className="py-6 text-center text-sm text-docs-body">
                                No pages or headings match.
                            </CommandPrimitive.Empty>
                            {pages.map((page) => (
                                <CommandPrimitive.Group
                                    key={page.url}
                                    heading={<span className="text-slate-500">{page.title}</span>}
                                    className="px-2 py-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium"
                                >
                                    <CommandPrimitive.Item
                                        value={page.url}
                                        keywords={[page.title, page.group]}
                                        onSelect={() => go(page.url)}
                                        className={ITEM}
                                    >
                                        <FileText aria-hidden="true" className="text-slate-500" />
                                        <span>{page.title}</span>
                                        <span className="ml-auto text-xs text-slate-500">{page.group}</span>
                                    </CommandPrimitive.Item>
                                    {page.headings.map((heading) => (
                                        <CommandPrimitive.Item
                                            key={heading.url}
                                            value={heading.url}
                                            keywords={[heading.title]}
                                            onSelect={() => go(heading.url)}
                                            className={ITEM}
                                        >
                                            <Hash aria-hidden="true" className="text-slate-500" />
                                            <span>{heading.title}</span>
                                        </CommandPrimitive.Item>
                                    ))}
                                </CommandPrimitive.Group>
                            ))}
                        </CommandPrimitive.List>
                    </CommandPrimitive>
                </DialogPrimitive.Content>
            </DialogLayers>
        </DialogPrimitive.Root>
    );
}
