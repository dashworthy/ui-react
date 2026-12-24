import { Compartment, EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView, placeholder as placeholderText } from '@codemirror/view';
import { Bold, Code, Heading, Italic, Link, List, ListOrdered, SquareCode, Workflow } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useEffectEvent, useId, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';

import { moveFocus } from '../../lib/docs/shadow-focus';
import type { FocusStep } from '../../lib/docs/shadow-focus';
import { enterInShadow, moveInShadow } from '../../lib/grid/shadow-keys';
import { withDefaults } from '../../lib/labels';
import { LINK_ADDRESS, NEW_DIAGRAM } from '../../lib/markdown/format';
import type { MarkdownAction } from '../../lib/markdown/format';
import { cn } from '../../lib/utils';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../tabs';
import { baseExtensions, changeTo, fromProps, runAction, SPECIAL_CHARACTER, specialCharacterWords } from './editor-extensions';
import { MarkdownPreview } from './markdown-preview';
import type { MarkdownPreviewLabels } from './markdown-preview';

export type MarkdownEditorTab = 'write' | 'preview';

/**
 * Every word the editor writes itself, with its English. A toolbar button's
 * word is its name and its title, by the action it runs.
 */
export type MarkdownEditorLabels = {
    /** The toolbar's name, for a screen reader: `Formatting`. */
    formatting: string;
    /** `Heading`. */
    heading: string;
    /** `Bold`. */
    bold: string;
    /** `Italic`. */
    italic: string;
    /** `Bulleted list`. */
    bulletList: string;
    /** `Numbered list`. */
    numberedList: string;
    /** `Inline code`. */
    inlineCode: string;
    /** `Code block`. */
    codeBlock: string;
    /** `Link`. */
    link: string;
    /** `Diagram`. */
    diagram: string;
    /**
     * The title of a button with a shortcut, from its label and the key, B or
     * I, with Cmd on a Mac and Ctrl elsewhere: `Bold (⌘B)`, `Bold (Ctrl+B)`.
     */
    shortcut: (label: string, key: string, mac: boolean) => string;
    /** The Write tab: `Write`. */
    write: string;
    /** The Preview tab: `Preview`. */
    preview: string;
    /** The Preview tab when the text is blank: `Nothing to preview.` */
    nothingToPreview: string;
    /**
     * The mermaid the Diagram button inserts, in its fence, whose node names
     * are words: `flowchart TD`, then `A[Start] --> B[Finish]` on a line of its own.
     */
    newDiagram: string;
    /** The placeholder Link writes for the address, selected to type over: `url`, as in `[text](url)`. */
    linkAddress: string;
    /**
     * A control or invisible character drawn as a dot, by its code, as the
     * dot's title and its name for a screen reader: `Control character carriage return`.
     */
    specialCharacter: (code: number) => string;
    /** What a screen reader hears when a selection is deleted: `Selection deleted`. */
    selectionDeleted: string;
    /** The Preview tab's words, as `MarkdownPreview`'s `labels`. */
    markdownPreview: Partial<MarkdownPreviewLabels>;
};

const LABELS: MarkdownEditorLabels = {
    formatting: 'Formatting',
    heading: 'Heading',
    bold: 'Bold',
    italic: 'Italic',
    bulletList: 'Bulleted list',
    numberedList: 'Numbered list',
    inlineCode: 'Inline code',
    codeBlock: 'Code block',
    link: 'Link',
    diagram: 'Diagram',
    shortcut: (label, key, mac) => `${label} (${mac ? '⌘' : 'Ctrl+'}${key})`,
    write: 'Write',
    preview: 'Preview',
    nothingToPreview: 'Nothing to preview.',
    newDiagram: NEW_DIAGRAM,
    linkAddress: LINK_ADDRESS,
    specialCharacter: specialCharacterWords,
    selectionDeleted: 'Selection deleted',
    markdownPreview: {},
};

export type MarkdownEditorProps = {
    /**
     * The text, when the app holds it. It is shown and sent exactly as given:
     * line breaks, tabs and trailing spaces included. The editor shows and
     * posts only this: a change goes to `onChange`, and stays once the app
     * passes it back as `value`.
     */
    value?: string;
    /** The first text, when the editor holds the text itself. A form reset goes back to it. */
    defaultValue?: string;
    /** Called with the whole text, exactly as typed, after each change. */
    onChange?: (value: string) => void;
    /** The form field's name: a hidden input of this name holds the text, so a form posts it. */
    name?: string;
    /** The text box's id. */
    id?: string;
    /** Names the text box, as a label's id. */
    'aria-labelledby'?: string;
    /** Names the text box, when there is no visible label. */
    'aria-label'?: string;
    /** Describes the text box, as the ids of a hint or an error. */
    'aria-describedby'?: string;
    /** Marks the text as invalid: a red border, and aria-invalid on the text box. */
    'aria-invalid'?: boolean | 'true' | 'false';
    /** Marks the text box as required, for a screen reader. */
    'aria-required'?: boolean | 'true' | 'false';
    /** No editing, no focus, and the hidden input is disabled, so a form does not post it. */
    disabled?: boolean;
    /** No editing, but the text can be focused, selected and copied, and a form posts it. */
    readOnly?: boolean;
    /** Shown while the text is empty. */
    placeholder?: string;
    /** The editor's height while its text is short: a CSS length, or pixels. Default `8rem`. */
    minHeight?: string | number;
    /** The height it grows to with its text, then scrolls: a CSS length, or pixels. Default `24rem`. */
    maxHeight?: string | number;
    /** The tab it opens on. Default `write`. */
    defaultTab?: MarkdownEditorTab;
    /** The origins whose images the Preview tab shows, as MarkdownPreview's `imageOrigins`. Default none. */
    imageOrigins?: readonly string[];
    /** The words the editor writes itself, its Preview tab's included; each one left out is the English. */
    labels?: Partial<MarkdownEditorLabels>;
    className?: string;
};

type Tool = { action: MarkdownAction; Icon: LucideIcon; key?: string };

/** The toolbar's buttons, in groups. */
const TOOLS: Tool[][] = [
    [
        { action: 'heading', Icon: Heading },
        { action: 'bold', Icon: Bold, key: 'B' },
        { action: 'italic', Icon: Italic, key: 'I' },
    ],
    [
        { action: 'bulletList', Icon: List },
        { action: 'numberedList', Icon: ListOrdered },
    ],
    [
        { action: 'inlineCode', Icon: Code },
        { action: 'codeBlock', Icon: SquareCode },
        { action: 'link', Icon: Link },
    ],
    [{ action: 'diagram', Icon: Workflow }],
];

/** The keys that move focus along the toolbar, going round at the ends. */
const TOOLBAR_KEYS: Partial<Record<string, FocusStep>> = { ArrowRight: 'next', ArrowLeft: 'previous', Home: 'first', End: 'last' };

const noSubscribe = () => () => {};

/** Whether the keyboard's command key is ⌘, as CodeMirror reads it for Mod-B. False on the server and until hydrated. */
const isMac = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform);

const cssLength = (length: string | number) => (typeof length === 'number' ? `${length}px` : length);

/** A focus outline that draws in a shadow root: a style and width of its own, read from no Tailwind variable. */
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-primary';

/**
 * The formatting toolbar: one Tab stop, then the arrow keys, Home and End
 * move along it, in the document or a shadow root. A button runs its action
 * on the selection and gives focus back to the text; a click keeps the
 * focus in the text throughout.
 */
function Toolbar({
    controls,
    disabled,
    mac,
    words,
    onAction,
}: {
    controls: string;
    disabled: boolean;
    mac: boolean;
    words: MarkdownEditorLabels;
    onAction: (action: MarkdownAction) => void;
}) {
    const [current, setCurrent] = useState<MarkdownAction>('heading');
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const step = TOOLBAR_KEYS[event.key];
        const root = event.currentTarget.getRootNode() as Document | ShadowRoot;

        if (step && !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)) {
            event.preventDefault();
            moveFocus([...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)')], root, step, true);
        }
    };

    return (
        <div role="toolbar" aria-label={words.formatting} aria-controls={controls} className="flex flex-wrap items-center gap-0.5" onKeyDown={onKeyDown}>
            {TOOLS.map((group, n) => (
                <div key={n} className="flex items-center gap-0.5">
                    {n > 0 && <span aria-hidden="true" className="mx-1 h-4 w-px bg-border" />}
                    {group.map(({ action, Icon, key }) => (
                        <button
                            key={action}
                            type="button"
                            aria-label={words[action]}
                            aria-keyshortcuts={key ? `${mac ? 'Meta' : 'Control'}+${key}` : undefined}
                            title={key ? words.shortcut(words[action], key, mac) : words[action]}
                            tabIndex={action === current ? 0 : -1}
                            disabled={disabled}
                            data-action={action}
                            // A click must not take the focus, and the selection with it, from the text.
                            onMouseDown={(event) => event.preventDefault()}
                            onFocus={() => setCurrent(action)}
                            onClick={() => onAction(action)}
                            className={cn(
                                'inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50',
                                FOCUS,
                            )}
                        >
                            <Icon aria-hidden="true" className="size-4" />
                        </button>
                    ))}
                </div>
            ))}
        </div>
    );
}

/**
 * A markdown editor for text that is sent on as written, such as a coding
 * agent's instructions: a CodeMirror source editor with markdown colours,
 * a formatting toolbar, and a Preview tab that draws the markdown as
 * `MarkdownPreview` does. The text is never changed on its way in or out.
 * It works in a form (`name`), with a label and an error (`id`,
 * `aria-labelledby`, `aria-describedby`, `aria-invalid`, `aria-required`),
 * goes back to `defaultValue` when its form is reset, and works inside a
 * shadow root.
 */
export function MarkdownEditor({
    value,
    defaultValue,
    onChange,
    name,
    id,
    'aria-labelledby': labelledBy,
    'aria-label': label,
    'aria-describedby': describedBy,
    'aria-invalid': ariaInvalid,
    'aria-required': ariaRequired,
    disabled = false,
    readOnly = false,
    placeholder,
    minHeight = '8rem',
    maxHeight = '24rem',
    defaultTab = 'write',
    imageOrigins,
    labels,
    className,
}: MarkdownEditorProps) {
    const words = withDefaults(LABELS, labels);
    const ownId = useId();
    const textId = id ?? `${ownId}-text`;
    const invalid = ariaInvalid === true || ariaInvalid === 'true';
    const required = ariaRequired === true || ariaRequired === 'true';
    const mac = useSyncExternalStore(noSubscribe, isMac, () => false);
    const [tab, setTab] = useState<MarkdownEditorTab>(defaultTab);
    const controlled = value !== undefined;
    const [own, setOwn] = useState(defaultValue ?? '');
    // The text shown, posted and previewed: the app's, when it holds the text, or else the editor's own.
    const text = controlled ? value : own;
    // Draws the editor again after a change, so a change the app did not take is put back.
    const [, redraw] = useReducer((count: number) => count + 1, 0);
    const outer = useRef<HTMLDivElement>(null);
    const host = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView | null>(null);
    const [settings] = useState(() => new Compartment());

    const changed = useEffectEvent((next: string) => {
        if (controlled) {
            redraw();
        } else {
            setOwn(next);
        }

        onChange?.(next);
    });

    // A form reset puts defaultValue back, as it does a textarea's: the editor's own text, or the app's through onChange.
    const reset = useEffectEvent(() => {
        const initial = defaultValue ?? '';

        if (!controlled) {
            setOwn(initial);
        }

        if (text !== initial) {
            onChange?.(initial);
        }
    });

    // A dot drawn as the text changes or scrolls into view is named with the words of the latest render.
    const describe = useEffectEvent((code: number) => words.specialCharacter(code));

    /** The settings that follow the props: the text box's attributes, read-only, editable, the placeholder and CodeMirror's words. */
    const settingsOf = (): Extension => {
        const attributes: Record<string, string> = { id: textId, spellcheck: 'true' };

        for (const [key, value] of Object.entries({
            'aria-labelledby': labelledBy,
            'aria-label': label,
            'aria-describedby': describedBy,
            'aria-invalid': invalid ? 'true' : undefined,
            'aria-required': required ? 'true' : undefined,
            'aria-disabled': disabled ? 'true' : undefined,
        })) {
            if (value) {
                attributes[key] = value;
            }
        }

        return [
            EditorView.contentAttributes.of(attributes),
            EditorState.readOnly.of(disabled || readOnly),
            EditorView.editable.of(!disabled),
            placeholder ? placeholderText(placeholder) : [],
            EditorState.phrases.of({ 'Selection deleted': words.selectionDeleted }),
        ];
    };
    const configured = useEffectEvent(settingsOf);

    useLayoutEffect(() => {
        const parent = host.current!;
        const root = parent.getRootNode();
        const editor = new EditorView({
            parent,
            // The root CodeMirror mounts its styles in and reads the selection from: a shadow root when the editor is in one.
            root: root instanceof Document || (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) ? root : undefined,
            state: EditorState.create({
                doc: text,
                extensions: [
                    baseExtensions(
                        (next) => changed(next),
                        (code) => describe(code),
                    ),
                    settings.of(configured()),
                ],
            }),
        });

        view.current = editor;

        return () => {
            editor.destroy();
            view.current = null;
        };
        // The editor is made once, with the text it starts with; the effects below keep its text and settings up to date.
    }, [settings]);

    // settingsOf reads these props.
    useEffect(() => {
        view.current?.dispatch({ effects: settings.reconfigure(settingsOf()) });
    }, [textId, labelledBy, label, describedBy, invalid, required, disabled, readOnly, placeholder, words.selectionDeleted, settings]);

    // The dots drawn already are named again when the words change: CodeMirror keeps a dot as long as its character.
    useEffect(() => {
        for (const dot of host.current?.querySelectorAll<HTMLElement>(`.${SPECIAL_CHARACTER}[data-code]`) ?? []) {
            const name = words.specialCharacter(Number(dot.dataset.code));

            if (dot.title !== name) {
                dot.title = name;
                dot.setAttribute('aria-label', name);
            }
        }
    });

    // After each render the editor shows `text`: a new value from the app, or the app's value again after a change it
    // did not take. Only the part that differs is replaced, so the selection keeps its place.
    useLayoutEffect(() => {
        const editor = view.current;
        const shown = editor?.state.doc.toString();

        if (editor && shown !== undefined && shown !== text) {
            editor.dispatch({ changes: changeTo(shown, text), annotations: fromProps.of(true) });
        }
    });

    useEffect(() => {
        const form = outer.current?.closest('form');

        if (!form) {
            return;
        }

        const onReset = () => reset();

        form.addEventListener('reset', onReset);

        return () => form.removeEventListener('reset', onReset);
    }, []);

    const act = (action: MarkdownAction) => {
        const editor = view.current;

        if (editor && runAction(editor, action, { newDiagram: words.newDiagram, linkAddress: words.linkAddress })) {
            editor.focus();
        }
    };

    const frame = invalid
        ? 'border-destructive-foreground has-[.cm-focused]:[box-shadow:0_0_0_1px_var(--color-destructive-foreground)]'
        : 'border-control has-[.cm-focused]:border-primary has-[.cm-focused]:[box-shadow:0_0_0_1px_var(--color-primary)]';

    return (
        <div
            ref={outer}
            data-slot="markdown-editor"
            data-invalid={invalid || undefined}
            data-disabled={disabled || undefined}
            data-readonly={readOnly || undefined}
            className={cn(
                'flex w-full min-w-0 flex-col rounded-md border-solid [border-width:1px] bg-background text-foreground',
                frame,
                (disabled || readOnly) && 'bg-muted',
                disabled && 'text-muted-foreground',
                className,
            )}
            style={{ '--markdown-editor-min-height': cssLength(minHeight), '--markdown-editor-max-height': cssLength(maxHeight) } as CSSProperties}
        >
            <Tabs value={tab} onValueChange={(next) => setTab(next as MarkdownEditorTab)} className="gap-0">
                <div className="flex flex-wrap items-center justify-between gap-2 [border-bottom-style:solid] [border-bottom-width:1px] border-border px-2 py-1.5">
                    <TabsList
                        className="h-8"
                        // In a shadow root Radix cannot see which tab has focus, so these move it.
                        onKeyDownCapture={(event) => moveInShadow(event, TOOLBAR_KEYS, '[role=tab]', true)}
                        onFocus={(event) => enterInShadow(event, (list) => list.querySelector<HTMLElement>('[role=tab][data-state=active]'))}
                    >
                        {(['write', 'preview'] as const).map((value) => (
                            <TabsTrigger
                                key={value}
                                value={value}
                                className={cn(
                                    'border-solid px-3 data-[state=active]:border-control dark:data-[state=active]:border-control',
                                    FOCUS,
                                )}
                            >
                                {value === 'write' ? words.write : words.preview}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                    {tab === 'write' && <Toolbar controls={textId} disabled={disabled || readOnly} mac={mac} words={words} onAction={act} />}
                </div>
                {/* The Write tab stays mounted, so the text keeps its undo history and selection. */}
                <TabsContent value="write" forceMount hidden={tab !== 'write'} tabIndex={-1}>
                    <div ref={host} data-slot="markdown-editor-text" />
                </TabsContent>
                <TabsContent
                    value="preview"
                    className={cn('overflow-y-auto px-3 py-2 focus-visible:-outline-offset-2', FOCUS)}
                    style={{ minHeight: 'var(--markdown-editor-min-height)', maxHeight: 'var(--markdown-editor-max-height)' }}
                >
                    {text.trim() === '' ? (
                        <p className="text-sm text-muted-foreground">{words.nothingToPreview}</p>
                    ) : (
                        <MarkdownPreview markdown={text} imageOrigins={imageOrigins} labels={words.markdownPreview} />
                    )}
                </TabsContent>
            </Tabs>
            {name !== undefined && <input type="hidden" name={name} value={text} disabled={disabled} />}
        </div>
    );
}
