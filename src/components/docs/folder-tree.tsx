import { FileText, Folder } from 'lucide-react';
import { useMemo, useRef } from 'react';

import { parseTree } from '../../lib/docs/tree-spec';
import type { TreeRowSpec, TreeSpec } from '../../lib/docs/tree-spec';
import { progress, rise, useScrollIn } from '../../lib/docs/use-scroll-in';
import { cn } from '../../lib/utils';
import { FigureFrame } from './figure-frame';

/*
 * A folder tree: files and folders drawn from a text spec (see parseTree),
 * with hairline guides that draw down as each row comes in. Each folder's
 * rows are a list inside its item, so a screen reader hears which folder
 * holds each file, and how deep.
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

/** A guide in a row's indent: `line` draws it, `elbow` turns it to the row, and `stops` ends it at the row. */
type Guide = { line: boolean; elbow: boolean; stops: boolean };

/** A row with its place in the spec, its guides and the rows in it. */
type TreeNode = { at: number; row: TreeRowSpec; guides: Guide[]; children: TreeNode[] };

/**
 * The rows nested in their folders, with each row's guides: one a level.
 * An ancestor's guide runs on while that ancestor has a later sibling, and
 * a row's own guide stops at it when it is the last in its folder. Two
 * passes over the rows, so the work grows with the rows and their depth.
 */
function treeNodes(rows: readonly TreeRowSpec[]): TreeNode[] {
    // Whether each row has a later sibling: read from the end, `open[d]` is
    // whether the next row at depth d or less is at depth d.
    const goesOn: boolean[] = new Array<boolean>(rows.length);
    const open: boolean[] = [];

    for (let i = rows.length - 1; i >= 0; i -= 1) {
        const { depth } = rows[i];
        goesOn[i] = open[depth] === true;
        open.length = depth + 1;
        open[depth] = true;
    }

    const top: TreeNode[] = [];
    // The latest row at each depth: a row's ancestors, while it is read.
    const path: TreeNode[] = [];

    rows.forEach((row, at) => {
        const guides = Array.from({ length: row.depth }, (_, d): Guide => {
            const last = d === row.depth - 1;

            return {
                line: last || goesOn[path[d + 1].at],
                elbow: last,
                stops: last && !goesOn[at],
            };
        });
        const node: TreeNode = { at, row, guides, children: [] };

        (row.depth === 0 ? top : path[row.depth - 1].children).push(node);
        path.length = row.depth;
        path[row.depth] = node;
    });

    return top;
}

function TreeFigure({ spec }: { spec: TreeSpec }) {
    const { rows } = spec;
    const ref = useRef<HTMLElement>(null);
    const { time, replay, canPlay } = useScrollIn(ref, rows.length * TREE_GAP + 320);
    // Worked out once a spec, not on every frame of the scroll-in.
    const nodes = useMemo(() => treeNodes(rows), [rows]);

    return (
        <FigureFrame
            caption={spec.caption}
            label="A folder tree"
            figureRef={ref}
            onReplay={canPlay ? replay : undefined}
        >
            <ul
                role="list"
                className="mx-auto max-w-xl list-none rounded-[2px] border border-docs-line bg-white py-2 pl-0 font-mono text-[12px]"
            >
                {nodes.map((node) => (
                    <TreeItem key={node.at} node={node} time={time} />
                ))}
            </ul>
        </FigureFrame>
    );
}

/** A row, and the list of the rows in it when it is a folder that holds any. */
function TreeItem({ node, time }: { node: TreeNode; time: number }) {
    const { at, row, guides, children } = node;
    const folder = row.name.endsWith('/');
    const Icon = folder ? Folder : FileText;
    const shown = progress(time, at * TREE_GAP, 260);

    return (
        <li>
            <div className="flex items-stretch pr-3" style={rise(shown)}>
                <span className="w-3 flex-none" />
                {guides.map((guide, d) => (
                    <span key={d} className="relative w-4 flex-none">
                        {guide.line && (
                            <span
                                style={{
                                    // The guide draws down as its row comes in.
                                    transform: `scaleY(${shown})`,
                                    transformOrigin: 'top',
                                }}
                                className={cn(
                                    'absolute left-[5px] w-px bg-docs-line',
                                    guide.stops ? 'top-0 h-[14px]' : 'inset-y-0',
                                )}
                            />
                        )}
                        {guide.elbow && <span className="absolute top-[14px] left-[5px] h-px w-2.5 bg-docs-line" />}
                    </span>
                ))}
                <div className="flex min-w-0 flex-1 flex-col py-1.5 sm:flex-row sm:items-center sm:gap-4">
                    <span className={cn('flex items-center gap-2', folder ? 'text-docs-ink' : 'text-slate-600')}>
                        <Icon className="size-3.5 flex-none" aria-hidden="true" />
                        {row.name}
                    </span>
                    {row.note && (
                        <span className="pl-[22px] font-sans text-[12.5px] leading-snug text-slate-500 sm:ml-auto sm:pl-0 sm:text-right">
                            {row.note}
                        </span>
                    )}
                </div>
            </div>
            {children.length > 0 && (
                <ul role="list" className="m-0 list-none p-0">
                    {children.map((child) => (
                        <TreeItem key={child.at} node={child} time={time} />
                    ))}
                </ul>
            )}
        </li>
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
