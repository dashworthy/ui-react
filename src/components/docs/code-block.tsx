import * as TabsPrimitive from '@radix-ui/react-tabs';
import { Check, Copy, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent, ReactNode } from 'react';

import { shownTab, useChosenTabs } from '../../lib/docs/tab-choice';
import { FOCUS } from '../../lib/docs/tokens';
import { cn } from '../../lib/utils';
import { FigureFrame } from './figure-frame';
import { HighlightedCode } from './highlighted-code';
import { isShell, ShellCode, shellCopyText } from './shell-code';
import { TerminalWindow } from './terminal';

/** One tab of a code block: its code, and the label it has when the block has tabs. */
export type CodeTab = {
    /** The tab's label, such as `TypeScript`. A block of one tab can leave it out. */
    label?: string | null;
    /** The tab's own file name, shown in place of the block's when the tab shows. */
    title?: string | null;
    /** The language, such as `yaml`, `ts` or `sh`. Shell and console blocks draw as a terminal. */
    lang: string;
    code: string;
};

export type CodeBlockProps = {
    /** The file name over the code, such as `loom/flows/default.yaml`. */
    title?: string | null;
} & (
    | {
          /** The block's tabs: one tab for each language or program. */
          tabs: CodeTab[];
          code?: never;
          lang?: never;
      }
    | {
          /** The code of a block of one tab, in place of `tabs`. */
          code: string;
          /** The language of a block of one tab. */
          lang: string;
          tabs?: never;
      }
);

/** A block's code: shell and console blocks coloured as a terminal, the rest by Shiki. */
function Code({ tab, className }: { tab: CodeTab; className: string }) {
    return isShell(tab.lang, tab.code) ? (
        <ShellCode code={tab.code} className={className} />
    ) : (
        <HighlightedCode
            code={tab.code}
            lang={tab.lang}
            className={className}
        />
    );
}

/** What Copy copies: a console block's commands without prompts or output. */
function copyText(tab: CodeTab): string {
    return isShell(tab.lang, tab.code) ? shellCopyText(tab.code) : tab.code;
}

/**
 * A Copy button for a dark block: it copies `code` and says Copied for two
 * seconds, or Copy failed where the browser gives no clipboard, as on plain
 * http. What it says is for the code it copied: new code says Copy again.
 */
export function CopyButton({
    code,
    className,
    disabled = false,
}: {
    code: string;
    className?: string;
    disabled?: boolean;
}) {
    const [done, setDone] = useState<{ code: string; ok: boolean } | null>(null);
    const timer = useRef<number | undefined>(undefined);
    const shown = done?.code === code ? done : null;

    useEffect(() => () => window.clearTimeout(timer.current), []);

    const copy = async () => {
        let ok = true;

        try {
            // Undefined where the page is not a secure context, such as on plain http.
            const clipboard = navigator.clipboard as Clipboard | undefined;

            if (clipboard === undefined) {
                throw new Error('No clipboard');
            }

            await clipboard.writeText(code);
        } catch {
            ok = false;
        }

        setDone({ code, ok });
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setDone(null), 2000);
    };

    return (
        <button
            type="button"
            onClick={copy}
            disabled={disabled}
            className={cn(
                'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[2px] border-solid [border-width:1px] border-white/15 bg-docs-terminal/80 px-2.5 text-xs text-slate-300 motion-safe:transition-[color,background-color,border-color] hover:border-white/30 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-white/15 disabled:hover:text-slate-300',
                FOCUS.ring,
                className,
            )}
        >
            {shown?.ok ? (
                <Check className="size-3.5" aria-hidden="true" />
            ) : shown ? (
                <X className="size-3.5" aria-hidden="true" />
            ) : (
                <Copy className="size-3.5" aria-hidden="true" />
            )}
            <span aria-live="polite">
                {shown ? (shown.ok ? 'Copied' : 'Copy failed') : 'Copy'}
            </span>
        </button>
    );
}

/**
 * A tab in a block's dark bar: light text, white when chosen, and the docs
 * focus ring when focused. Its colours change in a transition that leaves out
 * outline-color, so the ring does not fade in from the text's colour, and none
 * plays under reduced motion; Copy's the same.
 */
const TAB =
    'h-7 rounded-[2px] px-2.5 font-mono text-[11px] font-medium whitespace-nowrap text-slate-400 motion-safe:transition-[color,background-color] hover:text-slate-200 data-[state=active]:bg-white/10 data-[state=active]:text-white';

/*
 * Radix's roving focus stops when document.activeElement changes, but in a
 * shadow root that is the host and never changes: it would focus, and so
 * show, every tab in turn and stop on the last. So the list moves focus
 * itself, one focus() each, for every key Radix moves it on (the arrows,
 * Home, End, PageUp and PageDown), and Radix's handlers are skipped.
 */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
    const all = [...(event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role=tab]') ?? [])];
    const at = all.indexOf(event.currentTarget);
    const to = ({ ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, PageUp: 0, End: all.length - 1, PageDown: all.length - 1 } as Record<string, number>)[event.key];

    // As Radix does: a key with a modifier, such as Alt+← for Back, is the browser's.
    if (to !== undefined && !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)) {
        event.preventDefault();
        all[(to + all.length) % all.length]?.focus();
    }
}

/** Tab onto the list: on to the shown tab. */
function toShownTab(event: FocusEvent<HTMLElement>) {
    if (event.target === event.currentTarget) {
        event.preventDefault();
        event.currentTarget.querySelector<HTMLElement>('[role=tab][data-state=active]')?.focus();
    }
}

/** The list of a block's tabs, named for screen readers. */
function TabList({ tabs, className }: { tabs: CodeTab[]; className?: string }) {
    return (
        <TabsPrimitive.List
            aria-label="Show the code in"
            className={cn('flex items-center', className)}
            onFocus={toShownTab}
        >
            {tabs.map((tab, n) => (
                <TabsPrimitive.Trigger
                    key={n}
                    value={String(n)}
                    className={cn(TAB, FOCUS.ring)}
                    onKeyDown={moveFocus}
                >
                    {tab.label ?? `Tab ${n + 1}`}
                </TabsPrimitive.Trigger>
            ))}
        </TabsPrimitive.List>
    );
}

/**
 * A tab's panel. Every panel stays mounted, hidden while another tab shows,
 * so a console tab types once per page load and coloured code stays
 * coloured. It fills its block, which clips what draws outside it, so its
 * focus is a solid outline inside its edge, as #4's TerminalWindow story
 * draws its panel's: sky-400, 3:1 or more on the terminal, from no
 * Tailwind variable that a shadow root lacks.
 */
function TabPanel({
    n,
    active,
    children,
}: {
    n: number;
    active: string;
    children: ReactNode;
}) {
    return (
        <TabsPrimitive.Content
            value={String(n)}
            forceMount
            hidden={active !== String(n)}
            className="outline-none focus-visible:outline-solid focus-visible:[outline-width:2px] focus-visible:-outline-offset-2 focus-visible:outline-sky-400"
        >
            {children}
        </TabsPrimitive.Content>
    );
}

/** Lines that end in `\r\n` or `\r` as lines that end in `\n`. */
const withLineFeeds = (code: string) => code.replace(/\r\n?/g, '\n');

/**
 * A code block in an article: dark, with an optional file name, tabs when
 * there are several and a Copy button. Give it `tabs`, or the `code` and
 * `lang` of a block of one tab. Lines may end in `\n`, `\r\n` or `\r`.
 */
export function CodeBlock(props: CodeBlockProps) {
    const tabs: CodeTab[] = (
        props.tabs ??
        (props.code === undefined
            ? []
            : [{ label: null, lang: props.lang, code: props.code }])
    ).map((tab) => ({ ...tab, code: withLineFeeds(tab.code) }));
    const [chosen, chooseTab] = useChosenTabs();
    // The tab the reader picked on this block, and the choices kept when
    // they did: it shows until a choice is kept after it, so a tab without
    // a label, which is never kept, can be picked too.
    const [own, setOwn] = useState<{
        index: number;
        chosen: readonly string[] | null;
    }>({ index: 0, chosen: null });
    const active = String(
        own.chosen === chosen
            ? own.index
            : shownTab(
                  tabs.map((tab) => tab.label),
                  chosen,
                  own.index,
              ),
    );
    const setActive = (value: string) => {
        const index = Number(value);
        setOwn({ index, chosen });
        const label = tabs[index]?.label;

        if (label) {
            chooseTab(label);
        }
    };
    const tabbed = tabs.length > 1 || tabs[0]?.label != null;
    const current = tabs[Number(active)] ?? tabs[0];

    if (!current) {
        return null;
    }

    // A tab with a file name of its own shows it in place of the block's.
    const title = current.title ?? props.title ?? null;

    if (tabs.every((tab) => isShell(tab.lang, tab.code))) {
        return (
            <ShellBlock
                title={title}
                tabs={tabs}
                active={active}
                onChange={setActive}
            />
        );
    }

    // Each border sets its own style and width: Tailwind's border reads --tw-border-style, which a shadow root never sets.
    const frame =
        'not-prose my-6 overflow-hidden rounded-[2px] border-solid [border-width:1px] border-docs-ink/15 bg-docs-terminal';

    if (tabbed) {
        return (
            <TabsPrimitive.Root
                value={active}
                onValueChange={setActive}
                className={frame}
            >
                <div className="flex items-center gap-2 [border-bottom-style:solid] [border-bottom-width:1px] border-white/10 bg-docs-terminal-bar px-3 py-2">
                    {title && (
                        <span className="mr-2 font-mono text-[11px] text-slate-400">
                            [ {title} ]
                        </span>
                    )}
                    <TabList tabs={tabs} className="h-8" />
                    <CopyButton code={copyText(current)} className="ml-auto" />
                </div>
                {tabs.map((tab, n) => (
                    <TabPanel key={n} n={n} active={active}>
                        <Code
                            tab={tab}
                            className="px-5 py-[18px] text-[13.5px]"
                        />
                    </TabPanel>
                ))}
            </TabsPrimitive.Root>
        );
    }

    if (title) {
        return (
            <div className={frame}>
                <div className="flex items-center gap-2 [border-bottom-style:solid] [border-bottom-width:1px] border-white/10 bg-docs-terminal-bar py-2 pr-3 pl-4">
                    <span className="truncate font-mono text-[11px] text-slate-400">
                        [ {title} ]
                    </span>
                    <CopyButton code={copyText(current)} className="ml-auto" />
                </div>
                <Code tab={current} className="px-5 py-[18px] text-[13.5px]" />
            </div>
        );
    }

    return (
        <div className={cn(frame, 'group relative')}>
            <CopyButton
                code={copyText(current)}
                // Shown at all times where the reader cannot hover, such as on a tablet.
                className="absolute top-2.5 right-2.5 opacity-100 motion-safe:transition-[opacity,color,background-color,border-color] [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100"
            />
            <Code
                tab={current}
                className="px-5 py-[18px] pr-24 text-[13.5px]"
            />
        </div>
    );
}

/**
 * A shell or console block as a terminal: a dark window with three dots,
 * titled by its tab (or "terminal"), and its tabs and Copy in the title bar.
 * A block with a title sits in a figure with that caption. The first tab's
 * console types its commands as it comes into view, once per page load.
 */
function ShellBlock({
    title,
    tabs,
    active,
    onChange,
}: {
    title: string | null;
    tabs: CodeTab[];
    active: string;
    onChange: (value: string) => void;
}) {
    const current = tabs[Number(active)] ?? tabs[0]!;
    const tabbed = tabs.length > 1;
    const body = 'px-4 py-4 text-[13px] sm:px-5';
    const copy = <CopyButton code={copyText(current)} />;
    const window = tabbed ? (
        <TabsPrimitive.Root value={active} onValueChange={onChange}>
            <TerminalWindow
                label={current.label ?? 'terminal'}
                tabs={<TabList tabs={tabs} className="h-7" />}
                actions={copy}
            >
                {tabs.map((tab, n) => (
                    <TabPanel key={n} n={n} active={active}>
                        <ShellCode
                            code={tab.code}
                            className={body}
                            animate={n === 0}
                        />
                    </TabPanel>
                ))}
            </TerminalWindow>
        </TabsPrimitive.Root>
    ) : (
        <TerminalWindow
            title={current.label ?? 'terminal'}
            label={current.label ?? 'terminal'}
            actions={copy}
        >
            <ShellCode code={current.code} className={body} animate />
        </TerminalWindow>
    );

    return title ? (
        <FigureFrame caption={title} label={title} plain>
            {window}
        </FigureFrame>
    ) : (
        <div className="not-prose my-6">{window}</div>
    );
}
