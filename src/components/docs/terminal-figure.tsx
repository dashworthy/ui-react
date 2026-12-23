import { useRef } from 'react';

import { parseTerminal } from '../../lib/docs/terminal-spec';
import type { TerminalSpec } from '../../lib/docs/terminal-spec';
import { cn } from '../../lib/utils';
import { FigureFrame } from './figure-frame';
import {
    choiceClass,
    choiceText,
    lineStyle,
    OutputLine,
    stateOf,
    TerminalPrefix,
    TerminalWindow,
    typed,
    useReveal,
} from './terminal';

/*
 * A terminal figure: an agent session drawn from a text spec (see
 * parseTerminal) in the landing page's terminal windows. Once it is in view,
 * a session of 20 lines or fewer plays in: the user's lines and the commands
 * type, and every other line appears after the one before. A line still to
 * come is see-through, not hidden, so a screen reader hears the whole
 * session at once; a line that types gives it its whole text, and hides the
 * typing from it.
 */

/** A line still to come: drawn see-through, so it keeps its space and screen readers still read it. */
const TO_COME = 'opacity-0';

export type TerminalFigureProps =
    | {
          /** The session, as text: `window: title` starts a window, and a mark starts each line (see parseTerminal). */
          source: string;
          spec?: never;
      }
    | {
          /** A session the host read or built itself. */
          spec: TerminalSpec;
          source?: never;
      };

/**
 * An agent session drawn as one or more terminal windows, played in when it
 * comes into view. A source with no lines is shown as it is, as plain text.
 */
export function TerminalFigure({ source, spec }: TerminalFigureProps) {
    const session = spec ?? parseTerminal(source ?? '');

    if (session === null) {
        return <TerminalSource source={source ?? ''} />;
    }

    return <TerminalFigureWindows spec={session} />;
}

/**
 * A session's steps, one a line in order across the windows: a command, the
 * user's line and the person's command type, as many characters as they
 * hold; everything else appears, a 0. `firstStep` is each item's first step,
 * by window.
 */
export function terminalSteps(spec: TerminalSpec): { steps: number[]; firstStep: number[][] } {
    const steps: number[] = [];
    const firstStep = spec.windows.map((window) =>
        window.items.map((item) => {
            const at = steps.length;

            if (item.type === 'output') {
                // A push a line: spreading a long output's lines into one call passes the call stack's limit.
                for (let n = 0; n < item.lines.length; n += 1) {
                    steps.push(0);
                }
            } else if (
                item.type === 'line' &&
                ['c', 'y', 'u'].includes(item.kind)
            ) {
                steps.push(Math.max(1, item.text.length));
            } else {
                steps.push(0);
            }

            return at;
        }),
    );

    return { steps, firstStep };
}

function TerminalFigureWindows({ spec }: { spec: TerminalSpec }) {
    const ref = useRef<HTMLDivElement>(null);
    const { steps, firstStep } = terminalSteps(spec);
    const reveal = useReveal(ref, steps);
    const hidden = (step: number) => stateOf(reveal, step) !== 'shown';

    return (
        <FigureFrame caption={spec.caption} label="A terminal">
            <div ref={ref} className="flex flex-col gap-4">
                {spec.windows.map((window, w) => (
                    <TerminalWindow
                        key={w}
                        title={window.title}
                        label={window.title}
                    >
                        <div className="flex flex-col gap-2.5 px-4 py-[18px] font-mono text-[12.5px] leading-[1.7] break-words whitespace-pre-wrap sm:px-5 sm:text-[13px]">
                            {window.items.map((item, i) => {
                                const step = firstStep[w][i];

                                if (
                                    item.type === 'output' ||
                                    (item.type === 'line' && item.kind === 'o')
                                ) {
                                    const lines =
                                        item.type === 'output'
                                            ? item.lines
                                            : [item.text];

                                    return (
                                        <div key={i}>
                                            {lines.map((text, n) => (
                                                <span
                                                    key={n}
                                                    className={cn(
                                                        'block',
                                                        hidden(step + n) &&
                                                            TO_COME,
                                                    )}
                                                >
                                                    <OutputLine
                                                        text={text}
                                                        first={n === 0}
                                                    />
                                                </span>
                                            ))}
                                        </div>
                                    );
                                }

                                if (item.type === 'question') {
                                    const style = lineStyle.q;

                                    return (
                                        <div
                                            key={i}
                                            className={cn(
                                                style.line,
                                                hidden(step) && TO_COME,
                                            )}
                                        >
                                            {item.text}
                                            <div className="mt-2 flex flex-col gap-0.5">
                                                {item.choices.map(
                                                    (label, n) => (
                                                        <div
                                                            key={n}
                                                            className={cn(
                                                                'px-2 py-1',
                                                                choiceClass(
                                                                    n ===
                                                                        item.chosen,
                                                                    false,
                                                                ),
                                                            )}
                                                        >
                                                            {choiceText(
                                                                n ===
                                                                    item.chosen,
                                                                n,
                                                                label,
                                                            )}
                                                        </div>
                                                    ),
                                                )}
                                            </div>
                                        </div>
                                    );
                                }

                                const style = lineStyle[item.kind];
                                const state = stateOf(reveal, step);

                                return (
                                    // The prefix hangs, so a wrapped line lines up under its text.
                                    <div
                                        key={i}
                                        className={cn(
                                            style.line,
                                            'flex',
                                            state === 'hidden' && TO_COME,
                                        )}
                                    >
                                        <TerminalPrefix
                                            className={cn(style.mark, 'flex-none')}
                                        >
                                            {style.prefix}
                                        </TerminalPrefix>
                                        <span className="min-w-0">
                                            {state === 'typing' &&
                                            steps[step] > 0
                                                ? typed(
                                                      [
                                                          {
                                                              text: item.text,
                                                              colour: null,
                                                          },
                                                      ],
                                                      reveal.chars,
                                                  )
                                                : item.text}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </TerminalWindow>
                ))}
            </div>
        </FigureFrame>
    );
}

/** A spec with no lines, shown as it is in a plain code block. */
function TerminalSource({ source }: { source: string }) {
    return (
        <pre className="not-prose my-6 overflow-x-auto rounded-[2px] border-solid [border-width:1px] border-docs-ink/15 bg-docs-terminal px-5 py-[18px] font-mono text-[13.5px] leading-[1.75] text-slate-200">
            <code>{source}</code>
        </pre>
    );
}
