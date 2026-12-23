import { Fragment, useId, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent } from 'react';

import { argWords, matches, matchingOptions } from '../../lib/docs/command-filter';
import { followFragment } from '../../lib/docs/fragment';
import { FOCUS } from '../../lib/docs/tokens';
import { cn } from '../../lib/utils';
import { DocsLink } from './docs-router';
import type { DocsLinkProps } from './docs-router';

/** A command of the list. */
export type CommandFilterRow = {
    /** The program, such as `loom`. */
    program: string;
    /** The subcommand words, such as `batch start`. */
    command: string;
    /** The arguments and options, as the usage shows them, such as `[--json]`. */
    args: string;
    /** Where the command is explained: its section, such as `#loom-start`, or another page. */
    href: string;
    /** What the command does, in a few words. Plain text: the filter matches it. */
    about: string;
    /** The command's options, such as `--to <stage>`, for the filter to match. */
    options: string[];
};

/** A group of commands, such as Set up, with a toggle of its own. */
export type CommandFilterGroup = {
    name: string;
    rows: CommandFilterRow[];
};

export type CommandFilterProps = {
    groups: CommandFilterGroup[];
};

type Row = CommandFilterRow & {
    group: string;
    /** The row's key: its group, program, command and arguments, which two programs or groups can share a command by. */
    key: string;
};

const noSubscribe = () => () => {};

/**
 * A command's focus: a solid accent outline 2px inside its edge, as the box
 * clips what draws outside a command, which fills its width. Not FOCUS.ring,
 * whose outline and white ring draw outside. No outline-2: its style is a
 * --tw-* variable, which a shadow root never gets.
 */
const INSET_FOCUS =
    'focus-visible:outline-solid focus-visible:[outline-width:2px] focus-visible:-outline-offset-2 focus-visible:outline-docs-accent';

/* Each border sets its own style and width: `border` and `border-b` read a variable that a shadow root never gets. */

/** Every row of the groups, each with a key of its own, which stays as the filter hides rows. */
function rowsOf(groups: CommandFilterGroup[]): Row[] {
    const seen = new Map<string, number>();

    return groups.flatMap((group) =>
        group.rows.map((row) => {
            const key = JSON.stringify([group.name, row.program, row.command, row.args]);
            const before = seen.get(key) ?? 0;

            seen.set(key, before + 1);

            // A row that repeats another's words, such as a command listed twice, is told apart by its count.
            return { ...row, group: group.name, key: before === 0 ? key : `${key} ${before}` };
        }),
    );
}

/**
 * A command's link: the host's link to another page, or a plain anchor to a
 * section of this page, which no router handles. In the light DOM the browser
 * follows the anchor and scrolls to the section. In a shadow root the browser
 * finds no fragment there, so followFragment scrolls to the section in the
 * same root and puts its hash in the address.
 */
function RowLink({ href, ...props }: DocsLinkProps) {
    return href.startsWith('#') ? <a href={href} onClick={followFragment} {...props} /> : <DocsLink href={href} {...props} />;
}

/**
 * CommandFilter: every command of a CLI in one list, with a text filter and
 * one toggle per group. Each row is a link to the command's section. The
 * whole list is in the page's first HTML, so without JavaScript it is all
 * there and the browser can search it; the controls work once the page has
 * loaded. It is reference, so nothing moves.
 */
export function CommandFilter({ groups }: CommandFilterProps) {
    const id = useId();
    const input = useRef<HTMLInputElement>(null);
    const list = useRef<HTMLUListElement>(null);
    // False in the server's HTML, true once the page has loaded.
    const ready = useSyncExternalStore(
        noSubscribe,
        () => true,
        () => false,
    );
    const [query, setQuery] = useState('');
    const [picked, setPicked] = useState<string[]>([]);

    const rows = rowsOf(groups);
    const shown = rows.filter((row) => (picked.length === 0 || picked.includes(row.group)) && matches(row, query));

    const toggle = (name: string) =>
        setPicked((now) => (now.includes(name) ? now.filter((group) => group !== name) : [...now, name]));

    const clear = () => {
        setQuery('');
        setPicked([]);
        input.current?.focus();
    };

    const links = () => [...(list.current?.querySelectorAll<HTMLAnchorElement>('a') ?? [])];

    const onInputKey = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Escape' && query !== '') {
            event.preventDefault();
            setQuery('');
        } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            links()[0]?.focus();
        } else if (event.key === 'Enter') {
            // An input method, such as a Japanese one, ends a word with Enter: that is not a choice of command.
            if (event.nativeEvent.isComposing || event.keyCode === 229) {
                return;
            }

            // With no filter and no group, the first command is not a choice either.
            if (query.trim() === '' && picked.length === 0) {
                return;
            }

            event.preventDefault();
            links()[0]?.click();
        }
    };

    const onListKey = (event: KeyboardEvent<HTMLUListElement>) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
            return;
        }

        const all = links();
        // The key's target is the focused command; document.activeElement would be the host in a shadow root.
        const at = all.indexOf(event.target as HTMLAnchorElement);
        const next = at + (event.key === 'ArrowDown' ? 1 : -1);

        event.preventDefault();

        if (next < 0) {
            input.current?.focus();
        } else {
            all[Math.min(next, all.length - 1)]?.focus();
        }
    };

    return (
        <div className="not-prose my-6 overflow-hidden rounded-[2px] border-solid [border-width:1px] border-docs-line bg-white font-docs-heading">
            <div className="flex flex-wrap items-center gap-2 [border-bottom-style:solid] [border-bottom-width:1px] border-docs-line p-3">
                <label htmlFor={`${id}-q`} className="sr-only">
                    Filter commands or options
                </label>
                <input
                    ref={input}
                    id={`${id}-q`}
                    type="search"
                    value={query}
                    disabled={!ready}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={onInputKey}
                    placeholder="Filter commands or options, e.g. --record"
                    autoComplete="off"
                    spellCheck={false}
                    aria-controls={`${id}-list`}
                    aria-describedby={`${id}-count`}
                    // The placeholder is the only visible label, so it is text at 4.5:1; the edge marks the field at 3:1.
                    className={cn(
                        'h-9 min-w-0 flex-[1_1_240px] rounded-[2px] border-solid [border-width:1px] border-slate-500 bg-white px-2.5 text-[14px] text-docs-ink placeholder:text-slate-500 disabled:bg-docs-surface',
                        FOCUS.ring,
                    )}
                />
                <div role="group" aria-label="Groups" className="flex flex-wrap gap-2">
                    {groups.map((group) => {
                        const on = picked.includes(group.name);

                        return (
                            <button
                                key={group.name}
                                type="button"
                                aria-pressed={on}
                                disabled={!ready}
                                onClick={() => toggle(group.name)}
                                className={cn(
                                    'h-9 rounded-[2px] border-solid [border-width:1px] px-2.5 text-[13px]',
                                    FOCUS.ring,
                                    on
                                        ? 'border-docs-accent bg-docs-accent text-white'
                                        : 'border-docs-line bg-white text-docs-ink hover:border-slate-300 hover:bg-docs-surface',
                                )}
                            >
                                {group.name}
                            </button>
                        );
                    })}
                </div>
            </div>
            <p id={`${id}-count`} role="status" className="sr-only">
                {shown.length === 0
                    ? 'No command matches'
                    : shown.length === rows.length
                      ? `${rows.length} commands`
                      : `${shown.length} of ${rows.length} commands`}
            </p>
            {shown.length === 0 && (
                <div className="flex flex-wrap items-center gap-3 px-3.5 py-4 text-[14px] text-slate-500">
                    No command matches.
                    <button
                        type="button"
                        onClick={clear}
                        className={cn(
                            'h-8 rounded-[2px] border-solid [border-width:1px] border-docs-line bg-white px-2.5 text-[13px] text-docs-ink hover:bg-docs-surface',
                            FOCUS.ring,
                        )}
                    >
                        Clear filter
                    </button>
                </div>
            )}
            {/* Always in the page, empty when nothing matches, as the field's aria-controls names it. */}
            <ul
                ref={list}
                id={`${id}-list`}
                hidden={shown.length === 0}
                onKeyDown={onListKey}
                // A line between commands, each with its own style and width, as `divide-y` reads a variable that a shadow root never gets.
                className="[&>li+li]:[border-top-style:solid] [&>li+li]:[border-top-width:1px] [&>li+li]:border-[#f1f2f4]"
            >
                {shown.map((row) => {
                    // The options it matched on, when the usage does not show them.
                    const hits = matchingOptions(row, query).filter((option) => !row.args.includes(option));

                    return (
                        <li key={row.key}>
                            <RowLink
                                href={row.href}
                                className={cn(
                                    'group/row grid gap-x-4 gap-y-1 px-3.5 py-2.5 no-underline! hover:bg-docs-surface focus-visible:bg-docs-surface sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] sm:items-baseline',
                                    INSET_FOCUS,
                                )}
                            >
                                <span className="min-w-0 pl-[2ch] -indent-[2ch] font-mono text-[13px] leading-[1.6] break-words">
                                    <b className="font-semibold text-docs-ink">{row.program}</b>{' '}
                                    <span className="text-docs-accent decoration-1 underline-offset-[3px] group-hover/row:underline group-focus-visible/row:underline">
                                        {row.command}
                                    </span>
                                    {row.args && (
                                        <>
                                            {' '}
                                            <span className="text-slate-500">
                                                {argWords(row.args).map((word, w) => (
                                                    <Fragment key={w}>
                                                        {w > 0 && ' '}
                                                        <span className="whitespace-nowrap">{word}</span>
                                                    </Fragment>
                                                ))}
                                            </span>
                                        </>
                                    )}
                                </span>
                                <span className="min-w-0 text-[14px] leading-[1.55] text-docs-body">
                                    {row.about}{' '}
                                    <span className="text-[12px] whitespace-nowrap text-slate-500">· {row.group}</span>
                                    {hits.length > 0 && (
                                        <span className="mt-0.5 block font-mono text-[12px] text-slate-500">
                                            {hits.join(', ')}
                                        </span>
                                    )}
                                </span>
                            </RowLink>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
