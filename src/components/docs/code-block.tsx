import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { shownTab, useChosenTabs } from '../../lib/docs/tab-choice';
import { cn } from '../../lib/utils';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../tabs';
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

/** A Copy button for a dark block: it copies `code` and says Copied for two seconds. */
export function CopyButton({
    code,
    className,
    disabled = false,
}: {
    code: string;
    className?: string;
    disabled?: boolean;
}) {
    const [copied, setCopied] = useState(false);
    const timer = useRef<number | undefined>(undefined);

    useEffect(() => () => window.clearTimeout(timer.current), []);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => setCopied(false), 2000);
        } catch {
            setCopied(false);
        }
    };

    return (
        <button
            type="button"
            onClick={copy}
            disabled={disabled}
            className={cn(
                'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[2px] border border-white/15 bg-docs-terminal/80 px-2.5 text-xs text-slate-300 transition-colors hover:border-white/30 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-white/15 disabled:hover:text-slate-300',
                className,
            )}
        >
            {copied ? (
                <Check className="size-3.5" aria-hidden="true" />
            ) : (
                <Copy className="size-3.5" aria-hidden="true" />
            )}
            <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
        </button>
    );
}

/**
 * A code block in an article: dark, with an optional file name, tabs when
 * there are several and a Copy button. Give it `tabs`, or the `code` and
 * `lang` of a block of one tab.
 */
export function CodeBlock(props: CodeBlockProps) {
    const tabs: CodeTab[] =
        props.tabs ??
        (props.code === undefined
            ? []
            : [{ label: null, lang: props.lang, code: props.code }]);
    const [own, setOwn] = useState(0);
    const [chosen, chooseTab] = useChosenTabs();
    const active = String(
        shownTab(
            tabs.map((tab) => tab.label),
            chosen,
            own,
        ),
    );
    const setActive = (value: string) => {
        setOwn(Number(value));
        const label = tabs[Number(value)]?.label;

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

    const frame =
        'not-prose my-6 overflow-hidden rounded-[2px] border border-docs-ink/15 bg-docs-terminal';

    if (tabbed) {
        return (
            <Tabs
                value={active}
                onValueChange={setActive}
                className={cn(frame, 'gap-0')}
            >
                <div className="flex items-center gap-2 border-b border-white/10 bg-docs-terminal-bar px-3 py-2">
                    {title && (
                        <span className="mr-2 font-mono text-[11px] text-slate-400">
                            [ {title} ]
                        </span>
                    )}
                    <TabsList className="h-8 bg-transparent p-0">
                        {tabs.map((tab, n) => (
                            <TabsTrigger
                                key={n}
                                value={String(n)}
                                className="h-7 rounded-[2px] border-0 px-2.5 font-mono text-[11px] text-slate-400 hover:text-slate-200 data-[state=active]:bg-white/10 data-[state=active]:text-white data-[state=active]:shadow-none"
                            >
                                {tab.label ?? `Tab ${n + 1}`}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                    <CopyButton code={copyText(current)} className="ml-auto" />
                </div>
                {tabs.map((tab, n) => (
                    <TabsContent key={n} value={String(n)} className="mt-0">
                        <Code
                            tab={tab}
                            className="px-5 py-[18px] text-[13.5px]"
                        />
                    </TabsContent>
                ))}
            </Tabs>
        );
    }

    if (title) {
        return (
            <div className={frame}>
                <div className="flex items-center gap-2 border-b border-white/10 bg-docs-terminal-bar py-2 pr-3 pl-4">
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
                className="absolute top-2.5 right-2.5 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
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
 * A block with a title sits in a figure with that caption.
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
        <Tabs value={active} onValueChange={onChange} className="gap-0">
            <TerminalWindow
                label={current.label ?? 'terminal'}
                tabs={
                    <TabsList className="h-7 bg-transparent p-0">
                        {tabs.map((tab, n) => (
                            <TabsTrigger
                                key={n}
                                value={String(n)}
                                className="h-7 rounded-[2px] border-0 px-2.5 font-mono text-[11px] text-zinc-400 hover:text-zinc-200 data-[state=active]:bg-white/10 data-[state=active]:text-white data-[state=active]:shadow-none"
                            >
                                {tab.label ?? `Tab ${n + 1}`}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                }
                actions={copy}
            >
                {tabs.map((tab, n) => (
                    <TabsContent key={n} value={String(n)} className="mt-0">
                        <ShellCode
                            code={tab.code}
                            className={body}
                            animate={n === 0}
                        />
                    </TabsContent>
                ))}
            </TerminalWindow>
        </Tabs>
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
