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
import type { MarkdownAction } from '../../lib/markdown/format';
import { cn } from '../../lib/utils';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../tabs';
import { baseExtensions, changeTo, fromProps, runAction } from './editor-extensions';
import { MarkdownPreview } from './markdown-preview';

export type MarkdownEditorTab = 'write' | 'preview';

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
    className?: string;
};

type Tool = { action: MarkdownAction; label: string; Icon: LucideIcon; key?: string };

/** The toolbar's buttons, in groups. */
const TOOLS: Tool[][] = [
    [
        { action: 'heading', label: 'Heading', Icon: Heading },
        { action: 'bold', label: 'Bold', Icon: Bold, key: 'B' },
        { action: 'italic', label: 'Italic', Icon: Italic, key: 'I' },
    ],
    [
        { action: 'bulletList', label: 'Bulleted list', Icon: List },
        { action: 'numberedList', label: 'Numbered list', Icon: ListOrdered },
    ],
    [
        { action: 'inlineCode', label: 'Inline code', Icon: Code },
        { action: 'codeBlock', label: 'Code block', Icon: SquareCode },
        { action: 'link', label: 'Link', Icon: Link },
    ],
    [{ action: 'diagram', label: 'Diagram', Icon: Workflow }],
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
function Toolbar({ controls, disabled, mac, onAction }: { controls: string; disabled: boolean; mac: boolean; onAction: (action: MarkdownAction) => void }) {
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
        <div role="toolbar" aria-label="Formatting" aria-controls={controls} className="flex flex-wrap items-center gap-0.5" onKeyDown={onKeyDown}>
            {TOOLS.map((group, n) => (
                <div key={n} className="flex items-center gap-0.5">
                    {n > 0 && <span aria-hidden="true" className="mx-1 h-4 w-px bg-border" />}
                    {group.map(({ action, label, Icon, key }) => (
                        <button
                            key={action}
                            type="button"
                            aria-label={label}
                            aria-keyshortcuts={key ? `${mac ? 'Meta' : 'Control'}+${key}` : undefined}
                            title={key ? `${label} (${mac ? '⌘' : 'Ctrl+'}${key})` : label}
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
    className,
}: MarkdownEditorProps) {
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

    /** The settings that follow the props: the text box's attributes, read-only, editable and the placeholder. */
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
            state: EditorState.create({ doc: text, extensions: [baseExtensions((next) => changed(next)), settings.of(configured())] }),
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
    }, [textId, labelledBy, label, describedBy, invalid, required, disabled, readOnly, placeholder, settings]);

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

        if (editor && runAction(editor, action)) {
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
                                {value === 'write' ? 'Write' : 'Preview'}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                    {tab === 'write' && <Toolbar controls={textId} disabled={disabled || readOnly} mac={mac} onAction={act} />}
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
                    {text.trim() === '' ? <p className="text-sm text-muted-foreground">Nothing to preview.</p> : <MarkdownPreview markdown={text} imageOrigins={imageOrigins} />}
                </TabsContent>
            </Tabs>
            {name !== undefined && <input type="hidden" name={name} value={text} disabled={disabled} />}
        </div>
    );
}
