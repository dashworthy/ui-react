import { FileText, Folder } from 'lucide-react';
import { useRef } from 'react';

import { parseTree } from '../../lib/docs/tree-spec';
import type { TreeSpec } from '../../lib/docs/tree-spec';
import { progress, rise, useScrollIn } from '../../lib/docs/use-scroll-in';
import { cn } from '../../lib/utils';
import { FigureFrame } from './figure-frame';

/*
 * A folder tree: files and folders drawn from a text spec (see parseTree),
 * with hairline guides that draw down as each row comes in.
 */

/** The ms between one row's scroll-in and the next's. */
const TREE_GAP = 70;

export type FolderTreeProps =
    | {
          /** The tree's spec, as text: two spaces a level, `name  # note` (see parseTree). */
          source: string;
          spec?: never;
      }
    | {
          /** A tree the host read or built itself. */
          spec: TreeSpec;
          source?: never;
      };

/**
 * A folder tree with hairline guides, its rows played in when it comes into
 * view. A source that does not parse is shown as it is, as plain text.
 */
export function FolderTree({ source, spec }: FolderTreeProps) {
    const tree = spec ?? parseTree(source ?? '');

    if (tree === null) {
        return <TreeSource source={source ?? ''} />;
    }

    return <TreeFigure spec={tree} />;
}

function TreeFigure({ spec }: { spec: TreeSpec }) {
    const { rows } = spec;
    const ref = useRef<HTMLElement>(null);
    const { time, replay, canPlay } = useScrollIn(
        ref,
        rows.length * TREE_GAP + 320,
    );
    // Whether a row at this depth has a later sibling, so its guide goes on.
    const goesOn = (i: number, depth: number) => {
        for (const r of rows.slice(i + 1)) {
            if (r.depth < depth) {
                return false;
            }

            if (r.depth === depth) {
                return true;
            }
        }

        return false;
    };

    return (
        <FigureFrame
            caption={spec.caption}
            label="A folder tree"
            figureRef={ref}
            onReplay={canPlay ? replay : undefined}
        >
            <div className="mx-auto max-w-xl rounded-[2px] border border-docs-line bg-white py-2 font-mono text-[12px]">
                {rows.map((row, i) => {
                    const folder = row.name.endsWith('/');
                    const Icon = folder ? Folder : FileText;

                    return (
                        <div
                            key={i}
                            className="flex items-stretch pr-3"
                            style={rise(progress(time, i * TREE_GAP, 260))}
                        >
                            <span className="w-3 flex-none" />
                            {Array.from({ length: row.depth }, (_, d) => {
                                const last = d === row.depth - 1;
                                // An ancestor's guide shows while it has siblings below.
                                const ancestor = rows
                                    .slice(0, i)
                                    .findLast((r) => r.depth === d + 1);
                                const line = last
                                    ? true
                                    : ancestor !== undefined &&
                                      goesOn(rows.indexOf(ancestor), d + 1);

                                return (
                                    <span
                                        key={d}
                                        className="relative w-4 flex-none"
                                    >
                                        {line && (
                                            <span
                                                style={{
                                                    // The guide draws down as its row comes in.
                                                    transform: `scaleY(${progress(time, i * TREE_GAP, 260)})`,
                                                    transformOrigin: 'top',
                                                }}
                                                className={cn(
                                                    'absolute left-[5px] w-px bg-docs-line',
                                                    last &&
                                                        !goesOn(i, row.depth)
                                                        ? 'top-0 h-[14px]'
                                                        : 'inset-y-0',
                                                )}
                                            />
                                        )}
                                        {last && (
                                            <span className="absolute top-[14px] left-[5px] h-px w-2.5 bg-docs-line" />
                                        )}
                                    </span>
                                );
                            })}
                            <div className="flex min-w-0 flex-1 flex-col py-1.5 sm:flex-row sm:items-center sm:gap-4">
                                <span
                                    className={cn(
                                        'flex items-center gap-2',
                                        folder ? 'text-docs-ink' : 'text-slate-600',
                                    )}
                                >
                                    <Icon
                                        className="size-3.5 flex-none"
                                        aria-hidden="true"
                                    />
                                    {row.name}
                                </span>
                                {row.note && (
                                    <span className="pl-[22px] font-sans text-[12.5px] leading-snug text-slate-500 sm:ml-auto sm:pl-0 sm:text-right">
                                        {row.note}
                                    </span>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </FigureFrame>
    );
}

/** A spec that does not parse, shown as it is in a plain code block. */
function TreeSource({ source }: { source: string }) {
    return (
        <pre className="not-prose my-6 overflow-x-auto rounded-[2px] border border-docs-ink/15 bg-docs-terminal px-5 py-[18px] font-mono text-[13.5px] leading-[1.75] text-slate-200">
            <code>{source}</code>
        </pre>
    );
}
