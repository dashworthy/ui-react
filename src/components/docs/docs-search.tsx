import { FileText, Hash, Search } from 'lucide-react';
import { useEffect, useState } from 'react';

import { cn } from '../../lib/utils';
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from '../command';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../dialog';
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
    /** Whether this copy opens on ⌘K; only one copy on a page should. */
    listen?: boolean;
    className?: string;
};

/**
 * Matches when every word typed is in the item's title (its keywords), so
 * results stay literal rather than fuzzy. Titles that start with the query
 * rank first.
 */
function match(_value: string, search: string, keywords?: string[]): number {
    const text = (keywords ?? []).join(' ').toLowerCase();
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);

    if (words.length === 0) {
        return 1;
    }

    if (!words.every((word) => text.includes(word))) {
        return 0;
    }

    return text.startsWith(search.toLowerCase().trim()) ? 1 : 0.5;
}

/**
 * Search over the page titles and headings of the current docs version.
 * Opens with ⌘K or Ctrl+K. Going to a result goes through the host's router.
 */
export function DocsSearch({ pages, version, listen = true, className }: DocsSearchProps) {
    const [open, setOpen] = useState(false);
    const { navigate } = useDocsRouter();

    useEffect(() => {
        if (!listen) {
            return;
        }

        const onKey = (event: KeyboardEvent) => {
            if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                setOpen((value) => !value);
            }
        };

        window.addEventListener('keydown', onKey);

        return () => window.removeEventListener('keydown', onKey);
    }, [listen]);

    const go = (url: string) => {
        setOpen(false);
        navigate(url);
    };

    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className={cn(
                    'flex h-10 items-center gap-2.5 rounded-[2px] border border-docs-line bg-white px-3 text-sm text-docs-body transition-colors hover:border-docs-ink/40',
                    className,
                )}
            >
                <Search className="size-4" aria-hidden="true" />
                <span className="flex-1 text-left">Search docs</span>
                <kbd className="hidden rounded-[2px] border border-docs-line bg-docs-surface px-1.5 font-mono text-[11px] sm:inline">
                    ⌘K
                </kbd>
            </button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="top-[15vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl">
                    <DialogTitle className="sr-only">Search the docs</DialogTitle>
                    <DialogDescription className="sr-only">
                        {`Search page titles and headings in version ${version}`}
                    </DialogDescription>
                    <Command
                        filter={match}
                        className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group]]:px-2 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-2.5"
                    >
                        <CommandInput placeholder={`Search the ${version} docs…`} />
                        <CommandList className="max-h-[min(420px,60vh)]">
                            <CommandEmpty>No pages or headings match.</CommandEmpty>
                            {pages.map((page) => (
                                <CommandGroup key={page.url} heading={page.title}>
                                    <CommandItem
                                        value={page.url}
                                        keywords={[page.title, page.group]}
                                        onSelect={() => go(page.url)}
                                    >
                                        <FileText aria-hidden="true" />
                                        <span>{page.title}</span>
                                        <span className="ml-auto text-xs text-muted-foreground">
                                            {page.group}
                                        </span>
                                    </CommandItem>
                                    {page.headings.map((heading) => (
                                        <CommandItem
                                            key={heading.url}
                                            value={heading.url}
                                            keywords={[heading.title]}
                                            onSelect={() => go(heading.url)}
                                        >
                                            <Hash aria-hidden="true" />
                                            <span>{heading.title}</span>
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            ))}
                        </CommandList>
                    </Command>
                </DialogContent>
            </Dialog>
        </>
    );
}
