import { ArrowRight } from 'lucide-react';
import { Fragment, useRef } from 'react';

import { parseLanes } from '../../lib/docs/lanes-spec';
import type { LanesSpec } from '../../lib/docs/lanes-spec';
import { LONGEST_PLAY_MS, progress, rise, useScrollIn } from '../../lib/docs/use-scroll-in';
import { cn } from '../../lib/utils';
import { FigureFrame } from './figure-frame';

/*
 * Lanes: who calls whom, in turn, drawn from a text spec (see parseLanes)
 * as one column a lane and an arrow a call. A screen reader hears who calls
 * whom before each call, and whose note each note is, as the arrows say it
 * to the eye.
 */

/**
 * A label: `code` in mono, and a whole label that is a command (it starts
 * with one of `commands`, as a word) in mono. A backtick with no partner is
 * shown as it is.
 */
function LaneText({
    text,
    commands,
}: {
    text: string;
    commands: readonly string[];
}) {
    // A command breaks only at its spaces: its hyphens do not break.
    const code = (part: string, key?: number) => (
        <code key={key} className="font-mono text-[11.5px] text-docs-ink">
            {part.replaceAll('-', '\u2011')}
        </code>
    );

    if (
        commands.some(
            (name) =>
                text.startsWith(name) && !/\w/.test(text.charAt(name.length)),
        )
    ) {
        return code(text);
    }

    // Split at each backtick: the odd parts are code, but for a last one
    // whose backtick has no partner, and an empty pair, which show as text.
    const parts = text.split('`');

    return (
        <>
            {parts.map((part, i) => {
                if (i % 2 === 0) {
                    return <Fragment key={i}>{part}</Fragment>;
                }

                return part === '' || i === parts.length - 1 ? (
                    <Fragment key={i}>{i === parts.length - 1 ? `\`${part}` : '``'}</Fragment>
                ) : (
                    code(part, i)
                );
            })}
        </>
    );
}

/**
 * When the first step plays in, the ms between one step and the next for
 * lanes that play in LONGEST_PLAY_MS, and the ms the play lasts after the
 * last step begins.
 */
const LANE_START = 150;
const LANE_GAP = 230;
const LANE_TAIL = 300;

/** The px a call's label keeps clear of the lifelines at its ends, which its background would hide. */
const LABEL_CLEAR = 6;
/** The px from a lane's lifeline to the text of a call to itself: the loop's width, and a gap. */
const LOOP_TEXT = 28;

export type LanesProps = (
    | {
          /** The lanes' spec, as text: a `lanes:` line, then `a -> b: text` and `note a: text` (see parseLanes). */
          source: string;
          spec?: never;
      }
    | {
          /** Lanes the host read or built itself. */
          spec: LanesSpec;
          source?: never;
      }
) & {
    /**
     * Program names whose commands a label shows whole in mono: a label that
     * starts with one of them as a word, such as `loom next r-0001` with
     * `['loom']`. Code anywhere else in a label is marked with backticks.
     */
    commands?: readonly string[];
};

/**
 * Lanes: who calls whom, in turn, drawn as columns with each call an arrow
 * between them, played in step by step when it comes into view. A source
 * that does not parse is shown as it is, as plain text.
 */
export function Lanes({ source, spec, commands = [] }: LanesProps) {
    const lanes = spec ?? parseLanes(source ?? '');

    if (lanes === null) {
        return <LanesSource source={source ?? ''} />;
    }

    return <LanesFigure spec={lanes} commands={commands} />;
}

function LanesFigure({
    spec,
    commands,
}: {
    spec: LanesSpec;
    commands: readonly string[];
}) {
    const n = spec.lanes.length;
    const centre = (i: number) => ((i + 0.5) / n) * 100;
    const ref = useRef<HTMLElement>(null);
    // Lanes too long to play in LONGEST_PLAY_MS at LANE_GAP play their steps closer together.
    const gap = Math.min(
        LANE_GAP,
        (LONGEST_PLAY_MS - LANE_START - LANE_TAIL) / Math.max(spec.steps.length, 1),
    );
    const { time, replay, canPlay } = useScrollIn(
        ref,
        LANE_START + spec.steps.length * gap + LANE_TAIL,
    );
    const stepIn = (i: number) => progress(time, LANE_START + i * gap, 240);
    const drawnIn = (i: number) =>
        progress(time, LANE_START + i * gap + 60, 220);

    return (
        <FigureFrame
            caption={spec.caption}
            label="Who does what, in turn"
            figureRef={ref}
            onReplay={canPlay ? replay : undefined}
        >
            <div className="relative mx-auto max-w-2xl">
                {/* The lanes' hairline guides, under everything. */}
                {spec.lanes.map((_, i) => (
                    <span
                        key={i}
                        aria-hidden="true"
                        className="absolute top-8 bottom-0 w-px [translate:-50%_0] bg-docs-line"
                        style={{ left: `${centre(i)}%` }}
                    />
                ))}
                {/* No gap between the columns: each head is centred on its column, where its lifeline stands. */}
                <div
                    className="relative grid"
                    style={{
                        gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`,
                    }}
                >
                    {spec.lanes.map((label, i) => (
                        <div key={i} className="flex justify-center px-1">
                            <div className="max-w-full rounded-[2px] border-solid [border-width:1px] border-docs-ink bg-docs-ink px-2 py-1.5 text-center font-mono text-[11px] leading-snug text-white">
                                {label}
                            </div>
                        </div>
                    ))}
                </div>
                <ol className="relative mt-3 space-y-1">
                    {spec.steps.map((step, i) => {
                        if (step.type === 'note') {
                            return (
                                <li
                                    key={i}
                                    className="grid py-1.5"
                                    style={{
                                        gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`,
                                        ...rise(stepIn(i)),
                                    }}
                                >
                                    <span
                                        className="mx-1 rounded-[2px] border-solid [border-width:1px] border-docs-accent bg-white px-2 py-1.5 text-center text-[12.5px] leading-snug text-docs-accent"
                                        style={{ gridColumn: step.lane + 1 }}
                                    >
                                        <span className="sr-only">{`Note, ${spec.lanes[step.lane]}: `}</span>
                                        <LaneText text={step.text} commands={commands} />
                                    </span>
                                </li>
                            );
                        }

                        const left = Math.min(
                            centre(step.from),
                            centre(step.to),
                        );
                        const right = Math.max(
                            centre(step.from),
                            centre(step.to),
                        );
                        const self = step.from === step.to;
                        const rightward = step.to > step.from;

                        return (
                            <li key={i} className="relative pt-1 pb-3">
                                <div
                                    className="bg-docs-surface px-1 text-center text-[12.5px] leading-snug text-docs-body"
                                    style={{
                                        ...(self
                                            ? {
                                                  marginLeft: `calc(${centre(step.from)}% + ${LOOP_TEXT}px)`,
                                                  width:
                                                      step.from < n - 1
                                                          ? `calc(${centre(step.from + 1) - centre(step.from)}% - ${LOOP_TEXT + LABEL_CLEAR}px)`
                                                          : `calc(${100 - centre(step.from)}% - ${LOOP_TEXT}px)`,
                                                  textAlign: 'left',
                                              }
                                            : {
                                                  marginLeft: `calc(${left}% + ${LABEL_CLEAR}px)`,
                                                  width: `calc(${right - left}% - ${2 * LABEL_CLEAR}px)`,
                                              }),
                                        opacity: stepIn(i),
                                    }}
                                >
                                    <span className="sr-only">
                                        {self
                                            ? `${spec.lanes[step.from]}, to itself: `
                                            : `${spec.lanes[step.from]} to ${spec.lanes[step.to]}: `}
                                    </span>
                                    <LaneText text={step.text} commands={commands} />
                                </div>
                                {self && (
                                    // A loop out of the lane's lifeline and back, its head pointing at the lane.
                                    <div
                                        aria-hidden="true"
                                        className="absolute top-2 bottom-1.5 w-5 rounded-r-[4px] border-solid [border-width:1px_1px_1px_0] border-slate-500"
                                        style={{
                                            left: `${centre(step.from)}%`,
                                            opacity: drawnIn(i),
                                        }}
                                    >
                                        <ArrowRight
                                            className="absolute -bottom-px -left-1 size-3 [translate:0_calc(50%-0.5px)] rotate-180 text-slate-500"
                                            strokeWidth={1.5}
                                        />
                                    </div>
                                )}
                                {!self && (
                                    <div
                                        aria-hidden="true"
                                        className="absolute bottom-1.5 h-px bg-slate-500"
                                        style={{
                                            left: `${left}%`,
                                            width: `${right - left}%`,
                                            // The arrow draws across, from the lane that calls.
                                            clipPath:
                                                drawnIn(i) >= 1
                                                    ? undefined
                                                    : rightward
                                                      ? `inset(-6px ${(1 - drawnIn(i)) * 100}% -6px -6px)`
                                                      : `inset(-6px -6px -6px ${(1 - drawnIn(i)) * 100}%)`,
                                        }}
                                    >
                                        <ArrowRight
                                            className={cn(
                                                'absolute top-1/2 size-3 [translate:0_-50%] text-slate-500',
                                                rightward
                                                    ? '-right-1'
                                                    : '-left-1 rotate-180',
                                            )}
                                            strokeWidth={1.5}
                                        />
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ol>
            </div>
        </FigureFrame>
    );
}

/** A spec that does not parse, shown as it is in a plain code block. */
function LanesSource({ source }: { source: string }) {
    return (
        <pre className="not-prose my-6 overflow-x-auto rounded-[2px] border-solid [border-width:1px] border-docs-ink/15 bg-docs-terminal px-5 py-[18px] font-mono text-[13.5px] leading-[1.75] text-slate-200">
            <code>{source}</code>
        </pre>
    );
}
