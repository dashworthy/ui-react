import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent } from 'react';

import { moveFocus, useHideOthers } from '../../lib/docs/shadow-focus';
import type { FocusStep } from '../../lib/docs/shadow-focus';
import { FOCUS } from '../../lib/docs/tokens';
import { cn } from '../../lib/utils';
import { useDocsRouter } from './docs-router';

/** A version of the docs, for the version select. */
export type DocsVersion = {
    /** The version's id, such as `0.x`. */
    id: string;
    /** What the select shows after "Version", such as `0.x`. */
    label: string;
    /** Whether this is the latest version, which the select marks. */
    latest: boolean;
    /** The same page in this version, or its first page; null when the version has no page to go to. */
    url: string | null;
};

/** The keys that move focus in the list, as Radix's do: no wrapping round, as a select does not. */
const KEY_STEPS: Partial<Record<string, FocusStep>> = { ArrowDown: 'next', ArrowUp: 'previous', Home: 'first', End: 'last' };

export type VersionSelectProps = {
    /** The id of the version being read. */
    version: string;
    versions: DocsVersion[];
    className?: string;
};

/**
 * Picks the docs version. Each option already points at the same page in
 * that version, or its first page when the page is not there; a version
 * with no page to go to is listed but cannot be picked. Picking one goes
 * there through the host's router, which follows only web pages. The
 * button names the version being read, on the server too, and the select is
 * drawn light, in the docs colours. In a shadow root, the list opens inside
 * it, where the docs CSS is.
 */
export function VersionSelect({ version, versions, className }: VersionSelectProps) {
    const { navigate } = useDocsRouter();
    const current = versions.find((v) => v.id === version);
    const trigger = useRef<HTMLButtonElement>(null);
    // The shadow root the select is in, if it is in one: the list opens there, where the docs CSS and the host's
    // --docs-* colours are, not in document.body.
    const [container, setContainer] = useState<ShadowRoot | null>(null);

    useEffect(() => {
        const root = trigger.current?.getRootNode();

        setContainer(root instanceof ShadowRoot ? root : null);
    }, []);

    // The open list. In a shadow root, document.activeElement is the host, so Radix's arrow keys walk every version and
    // stop on the last, and its aria-hidden misses the rest of the root. There, these do that work, reading the root.
    const [list, setList] = useState<HTMLDivElement | null>(null);
    // Radix keeps the list's node set after it closes, so the open state says when the list is there.
    const [open, setOpen] = useState(false);
    // Whether the list has handed its focus on since it opened: once, for Radix's fallback on opening, and not each
    // time Radix gives the list focus, as it does when the mouse moves onto a version with no page.
    const handed = useRef(false);

    useHideOthers(container, open ? list : null);

    const move = (event: KeyboardEvent<HTMLDivElement>) => {
        const step = KEY_STEPS[event.key];

        if (!container || !step) {
            return;
        }

        // Radix's own handler, after this one, skips an event whose default is prevented.
        event.preventDefault();
        moveFocus([...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]:not([data-disabled])')], container, step);
    };
    // When Radix cannot see focus land on the version being read, it gives the list itself focus: this hands it on.
    const toPicked = (event: FocusEvent<HTMLDivElement>) => {
        if (container && event.target === event.currentTarget && !handed.current) {
            handed.current = true;
            event.currentTarget.querySelector<HTMLElement>('[role="option"][data-state="checked"]')?.focus();
        }
    };

    return (
        <SelectPrimitive.Root
            open={open}
            onOpenChange={(next) => {
                handed.current = false;
                setOpen(next);
            }}
            value={version}
            onValueChange={(id) => {
                const target = versions.find((v) => v.id === id);

                if (target?.url) {
                    navigate(target.url);
                }
            }}
        >
            <SelectPrimitive.Trigger
                ref={trigger}
                aria-label="Docs version"
                className={cn(
                    'not-prose flex h-9 w-full items-center justify-between gap-2 rounded-[2px] border-solid [border-width:1px] border-docs-line bg-white px-3 text-sm whitespace-nowrap text-docs-ink',
                    FOCUS.ring,
                    className,
                )}
            >
                {/* Its own text, not the picked option's, so the server render and a version missing from the list show it too. */}
                <SelectPrimitive.Value>{`Version ${current?.label ?? version}`}</SelectPrimitive.Value>
                <SelectPrimitive.Icon asChild>
                    <ChevronDown aria-hidden="true" className="size-4 flex-none text-slate-500" />
                </SelectPrimitive.Icon>
            </SelectPrimitive.Trigger>
            <SelectPrimitive.Portal container={container ?? undefined}>
                <SelectPrimitive.Content
                    ref={setList}
                    onKeyDown={move}
                    onFocus={toPicked}
                    position="popper"
                    sideOffset={4}
                    className="not-prose relative z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) overflow-x-hidden overflow-y-auto rounded-[2px] border-solid [border-width:1px] border-docs-line bg-white text-docs-ink [box-shadow:0_4px_6px_-1px_rgb(0_0_0/0.1),0_2px_4px_-2px_rgb(0_0_0/0.1)] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0"
                >
                    <SelectPrimitive.Viewport className="p-1">
                        {versions.map((v) => (
                            <SelectPrimitive.Item
                                key={v.id}
                                value={v.id}
                                disabled={!v.url}
                                className="relative flex w-full cursor-default items-center gap-2 rounded-[2px] py-1.5 pr-8 pl-2 text-sm text-docs-ink outline-none select-none data-[disabled]:text-slate-500 data-[highlighted]:bg-docs-surface data-[highlighted]:outline-solid data-[highlighted]:[outline-width:2px] data-[highlighted]:-outline-offset-2 data-[highlighted]:outline-docs-accent"
                            >
                                <SelectPrimitive.ItemText>{`Version ${v.label}`}</SelectPrimitive.ItemText>
                                {v.latest && (
                                    <span className="text-xs text-docs-body">
                                        <span className="sr-only">, </span>
                                        latest
                                    </span>
                                )}
                                <SelectPrimitive.ItemIndicator className="absolute right-2 flex items-center">
                                    <Check aria-hidden="true" className="size-4 text-docs-accent" />
                                </SelectPrimitive.ItemIndicator>
                            </SelectPrimitive.Item>
                        ))}
                    </SelectPrimitive.Viewport>
                </SelectPrimitive.Content>
            </SelectPrimitive.Portal>
        </SelectPrimitive.Root>
    );
}
