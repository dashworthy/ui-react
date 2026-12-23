import type { Meta, StoryObj } from '@storybook/react-vite';
import { useId, useState } from 'react';
import type { ComponentProps, KeyboardEvent } from 'react';

import { FOCUS } from '../../lib/docs/tokens';
import { cn } from '../../lib/utils';
import { docsPage, docsStoryParameters } from './docs-story';
import {
    choiceClass,
    choiceText,
    lineStyle,
    OutputLine,
    TerminalPrefix,
    TerminalWindow,
    TERMINAL_TOKEN_CLASSES,
} from './terminal';

const meta = {
    title: 'Docs/TerminalWindow',
    component: TerminalWindow,
    decorators: [docsPage],
    parameters: docsStoryParameters,
    args: {
        label: 'A terminal',
        title: 'zsh',
        children: (
            <pre className="px-4 py-3 font-mono text-[13px] leading-[1.75]">
                <span className="block">
                    <TerminalPrefix className={TERMINAL_TOKEN_CLASSES.prompt}>$ </TerminalPrefix>
                    <span className={TERMINAL_TOKEN_CLASSES.name}>loom</span>{' '}
                    <span className={TERMINAL_TOKEN_CLASSES.subcommand}>start</span>{' '}
                    <span className={TERMINAL_TOKEN_CLASSES.plain}>review</span>{' '}
                    <span className={TERMINAL_TOKEN_CLASSES.flag}>--title</span>{' '}
                    <span className={TERMINAL_TOKEN_CLASSES.string}>&quot;Fix the login page&quot;</span>
                </span>
                <OutputLine text="Started r-12 · review, waiting at plan" first />
                <OutputLine text='{"run":"r-12","stage":"plan","status":"waiting"}' first={false} />
                <OutputLine text="loom: no flow named reveiw" first={false} />
                <span className="block">
                    <TerminalPrefix className={TERMINAL_TOKEN_CLASSES.prompt}>$ </TerminalPrefix>
                    <span className={TERMINAL_TOKEN_CLASSES.comment}># a comment, at 4.5:1 on the terminal</span>
                </span>
            </pre>
        ),
    },
} satisfies Meta<typeof TerminalWindow>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Output lines colour run ids, stage names, status words, JSON and errors. */
export const Default: Story = {};

export const Untitled: Story = { args: { title: null } };

/** The package managers the tabs offer, each with its install command. */
const INSTALLS = [
    { name: 'npm', verb: 'i' },
    { name: 'pnpm', verb: 'add' },
    { name: 'yarn', verb: 'add' },
] as const;

/**
 * Tabs such as a code block's: the selected one has white text, a sky
 * underline (3:1 or more on the bar) and `aria-selected`; the arrow keys move
 * between them. Each controls the panel below the bar, which the selected
 * one labels. They and Copy show focus in the docs focus style, FOCUS.ring,
 * which stands out on the dark bar.
 */
function PackageTabs({ id, selected, onSelect }: { id: string; selected: number; onSelect: (n: number) => void }) {
    const move = (event: KeyboardEvent<HTMLButtonElement>) => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;

        if (step !== 0) {
            const next = (selected + step + INSTALLS.length) % INSTALLS.length;
            onSelect(next);
            (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
        }
    };

    return (
        <div role="tablist" aria-label="Package manager" className="flex gap-3">
            {INSTALLS.map(({ name }, n) => (
                <button
                    key={name}
                    id={`${id}-tab-${n}`}
                    type="button"
                    role="tab"
                    aria-selected={n === selected}
                    aria-controls={`${id}-panel`}
                    tabIndex={n === selected ? 0 : -1}
                    onClick={() => onSelect(n)}
                    onKeyDown={move}
                    className={cn(
                        n === selected
                            ? '[border-bottom-style:solid] [border-bottom-width:2px] border-sky-400 py-1 text-xs text-white'
                            : '[border-bottom-style:solid] [border-bottom-width:2px] border-transparent py-1 text-xs text-zinc-400 hover:text-zinc-200',
                        FOCUS.ring,
                    )}
                >
                    {name}
                </button>
            ))}
        </div>
    );
}

/** A window whose tabs choose the package manager, and whose panel shows its install command. */
function InstallWindow(props: ComponentProps<typeof TerminalWindow>) {
    const id = useId();
    const [selected, setSelected] = useState(0);
    const { name, verb } = INSTALLS[selected];

    return (
        <TerminalWindow {...props} tabs={<PackageTabs id={id} selected={selected} onSelect={setSelected} />}>
            <pre
                id={`${id}-panel`}
                role="tabpanel"
                aria-labelledby={`${id}-tab-${selected}`}
                tabIndex={0}
                // Its focus is a solid sky-400 outline 2px inside its edge. Not FOCUS.ring: the window clips what draws outside
                // the panel. An outline, as forced colours drop a box-shadow. No --tw-* variable, which a shadow root never gets.
                className="px-4 py-3 font-mono text-[13px] leading-[1.75] outline-none focus-visible:outline-solid focus-visible:[outline-width:2px] focus-visible:-outline-offset-2 focus-visible:outline-sky-400"
            >
                <span className="block">
                    <TerminalPrefix className={TERMINAL_TOKEN_CLASSES.prompt}>$ </TerminalPrefix>
                    <span className={TERMINAL_TOKEN_CLASSES.name}>{name}</span>{' '}
                    <span className={TERMINAL_TOKEN_CLASSES.subcommand}>{verb}</span>{' '}
                    <span className={TERMINAL_TOKEN_CLASSES.plain}>@dashworthy/ui-react</span>
                </span>
            </pre>
        </TerminalWindow>
    );
}

/**
 * A docs block puts its tabs after the dots and its actions, such as Copy, at
 * the right, and the title between them. The window has no tabs of its own:
 * it draws the ones it is given, and the block that owns them marks the
 * selected one and shows its panel, as here.
 */
export const WithTabsAndActions: Story = {
    args: {
        actions: (
            <button type="button" className={cn('h-7 rounded-[2px] border-solid [border-width:1px] border-white/15 px-2.5 text-xs text-slate-300', FOCUS.ring)}>
                Copy
            </button>
        ),
    },
    render: (args) => <InstallWindow {...args} />,
};

/** Each line kind with its prefix, hidden from screen readers, and a prompt box whose ❯ marks the chosen answer. */
export const LinesAndChoices: Story = {
    args: {
        title: 'agent — my-app',
        children: (
            <div className="flex flex-col gap-2.5 px-4 py-[18px] font-mono text-[13px] leading-[1.7] whitespace-pre-wrap">
                {(
                    [
                        ['u', 'Run the factory on "Add a --version flag"'],
                        ['c', 'loom next r-0001'],
                        ['a', 'planner › wrote a plan in PLAN.md'],
                        ['s', 'Stopped at gate plan-ok.'],
                        ['y', 'loom gate approve r-0001'],
                    ] as const
                ).map(([kind, text]) => (
                    <div key={kind} className={`${lineStyle[kind].line} flex`}>
                        <TerminalPrefix className={`${lineStyle[kind].mark} flex-none`}>{lineStyle[kind].prefix}</TerminalPrefix>
                        <span className="min-w-0">{text}</span>
                    </div>
                ))}
                <div className={lineStyle.q.line}>
                    Build to this plan?
                    <div className="mt-2 flex flex-col gap-0.5">
                        {['Approve', 'Reject, back to plan'].map((label, n) => (
                            <div key={label} className={`px-2 py-1 ${choiceClass(n === 1, n !== 1)}`}>
                                {choiceText(n === 1, n, label)}
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        ),
    },
};
