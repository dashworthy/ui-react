import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView, highlightSpecialChars } from '@codemirror/view';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DIAGRAM_BLOCK } from '../../lib/markdown/format';
import { HIDDEN_CHARACTER } from '../../lib/hidden-characters';
import { codePoint, EVERY_HIDDEN_CHARACTER, EVERY_HIDDEN_LINE } from '../../test-hidden-characters';
import { inShadow } from '../../test-shadow';
import { MarkdownEditor } from './markdown-editor';
import type { MarkdownEditorLabels, MarkdownEditorProps } from './markdown-editor';

afterEach(() => document.body.replaceChildren());

/** The editor's text box and its CodeMirror view. */
function textBox(name = 'Instructions', within: ParentNode = document) {
    const box = [...within.querySelectorAll<HTMLElement>('[role="textbox"]')].find((element) => element.getAttribute('aria-label') === name) ?? screen.getByRole('textbox', { name });

    return { box, view: EditorView.findFromDOM(box)! };
}

function renderEditor(props: Partial<MarkdownEditorProps> = {}) {
    const onChange = vi.fn();
    const result = render(
        <form>
            <MarkdownEditor aria-label="Instructions" name="instructions" onChange={onChange} {...props} />
        </form>,
    );

    return { ...result, onChange, form: result.container.querySelector('form')!, ...textBox() };
}

/** Selects `text` in the editor, the first time it appears. */
function select(view: EditorView, text: string) {
    const from = view.state.doc.toString().indexOf(text);

    act(() => view.dispatch({ selection: EditorSelection.range(from, from + text.length) }));
}

/** Types `text` at the cursor, as CodeMirror's input does. */
function type(view: EditorView, text: string) {
    act(() => view.dispatch(view.state.replaceSelection(text), { userEvent: 'input.type' }));
}

const posted = (form: HTMLFormElement) => new FormData(form).get('instructions');

const hex = (code: number) => code.toString(16).toUpperCase().padStart(4, '0');

/** Every word of the editor, in French. */
const FRENCH: MarkdownEditorLabels = {
    formatting: 'Mise en forme',
    heading: 'Titre',
    bold: 'Gras',
    italic: 'Italique',
    bulletList: 'Liste à puces',
    numberedList: 'Liste numérotée',
    inlineCode: 'Code en ligne',
    codeBlock: 'Bloc de code',
    link: 'Lien',
    diagram: 'Diagramme',
    shortcut: (label, key, mac) => `${label} — ${mac ? 'Cmd' : 'Ctrl'}+${key}`,
    write: 'Écrire',
    preview: 'Aperçu',
    nothingToPreview: 'Rien à afficher.',
    newDiagram: 'flowchart LR\n    A[Début] --> B[Fin]',
    linkAddress: 'adresse',
    specialCharacter: (code) => `Caractère de contrôle U+${hex(code)}`,
    selectionDeleted: 'Sélection supprimée',
    markdownPreview: { image: 'Illustration', imageNotLoaded: (host) => `Une image de ${host}, non chargée ici` },
};

/** The characters CodeMirror's highlightSpecialChars draws as a dot or a control picture, but for LF, which ends a line. */
const DRAWN_AS_DOTS = [
    ...Array.from({ length: 32 }, (_, code) => code).filter((code) => code !== 9 && code !== 10),
    ...Array.from({ length: 33 }, (_, n) => 0x7f + n),
    0xad,
    0x61c,
    0x200b,
    0x200e,
    0x200f,
    0x2028,
    0x2029,
    0x202d,
    0x202e,
    0x2066,
    0x2067,
    0x2069,
    0xfeff,
    0xfff9,
    0xfffa,
    0xfffb,
    0xfffc,
];

/** The title of each character drawn as a dot in `root`, in order. */
const dotTitles = (root: ParentNode) => [...root.querySelectorAll('.cm-specialChar')].map((dot) => dot.getAttribute('title'));

describe('MarkdownEditor', () => {
    it('is a text box named, described and marked invalid as the form says', () => {
        render(
            <>
                <span id="label">Worker instructions</span>
                <span id="error">Write at least one line.</span>
                <MarkdownEditor id="instructions" aria-labelledby="label" aria-describedby="error" aria-invalid />
            </>,
        );

        const box = screen.getByRole('textbox', { name: 'Worker instructions' });

        expect(box).toHaveAttribute('id', 'instructions');
        expect(box).toHaveAccessibleDescription('Write at least one line.');
        expect(box).toHaveAttribute('aria-invalid', 'true');
        expect(box).toHaveAttribute('aria-multiline', 'true');
        expect(box.closest('[data-slot="markdown-editor"]')).toHaveAttribute('data-invalid', 'true');
        expect(box.closest('[data-slot="markdown-editor"]')).toHaveClass('border-destructive-foreground');
    });

    it('draws a valid editor with the control border and no aria-invalid', () => {
        const { box } = renderEditor({ 'aria-invalid': false });

        expect(box).not.toHaveAttribute('aria-invalid');
        expect(box.closest('[data-slot="markdown-editor"]')).toHaveClass('border-control');
    });

    it('puts aria-invalid and the description on the text box when the form gets an error after it mounted', () => {
        const { rerender } = render(
            <>
                <span id="error">Write at least one line.</span>
                <MarkdownEditor aria-label="Instructions" defaultValue="" />
            </>,
        );

        rerender(
            <>
                <span id="error">Write at least one line.</span>
                <MarkdownEditor aria-label="Instructions" defaultValue="" aria-invalid aria-describedby="error" />
            </>,
        );

        const { box } = textBox();

        expect(box).toHaveAttribute('aria-invalid', 'true');
        expect(box).toHaveAccessibleDescription('Write at least one line.');
        expect(box.closest('[data-slot="markdown-editor"]')).toHaveClass('border-destructive-foreground');
    });

    it('reads aria-invalid="true" as invalid, as the attribute is written', () => {
        const { box } = renderEditor({ 'aria-invalid': 'true' });

        expect(box).toHaveAttribute('aria-invalid', 'true');
        expect(box.closest('[data-slot="markdown-editor"]')).toHaveClass('border-destructive-foreground');
    });

    it('marks the text box required with aria-required, and follows it as it changes', () => {
        const { rerender } = render(<MarkdownEditor aria-label="Instructions" aria-required />);

        expect(textBox().box).toHaveAttribute('aria-required', 'true');

        rerender(<MarkdownEditor aria-label="Instructions" />);

        expect(textBox().box).not.toHaveAttribute('aria-required');
    });

    it('shows the placeholder while the text is empty', () => {
        const { box, container } = renderEditor({ placeholder: 'Tell the worker what to do' });

        expect(box).toHaveAttribute('aria-placeholder', 'Tell the worker what to do');
        expect(container.querySelector('.cm-placeholder')).toHaveTextContent('Tell the worker what to do');
    });

    it('grows from its min height to its max height, then scrolls', () => {
        const { box } = renderEditor({ minHeight: 120, maxHeight: '30rem' });
        const frame = box.closest<HTMLElement>('[data-slot="markdown-editor"]')!;

        expect(frame.style.getPropertyValue('--markdown-editor-min-height')).toBe('120px');
        expect(frame.style.getPropertyValue('--markdown-editor-max-height')).toBe('30rem');
    });

    describe('the text it saves', () => {
        const exact = 'Line one  \r\n\tindented\rold Mac line\n\n  - [ ] trailing\t​\n';

        it('posts the text exactly as given, CR, CRLF, tabs, trailing spaces and invisible characters included', () => {
            const { form, view } = renderEditor({ defaultValue: exact });

            expect(view.state.doc.toString()).toBe(exact);
            expect(posted(form)).toBe(exact);
        });

        it('posts and reports exactly what was typed, and changes nothing else', () => {
            const { form, view, onChange } = renderEditor({ defaultValue: exact });

            act(() => view.dispatch({ selection: EditorSelection.cursor(exact.length) }));
            type(view, 'two spaces  \tand a tab');

            expect(onChange).toHaveBeenLastCalledWith(`${exact}two spaces  \tand a tab`);
            expect(posted(form)).toBe(`${exact}two spaces  \tand a tab`);
        });

        it('writes only a line break on Enter: no list marker and no indent it was not given', () => {
            const { view, box, onChange } = renderEditor({ defaultValue: '\t- a tab-indented item' });

            act(() => view.dispatch({ selection: EditorSelection.cursor(view.state.doc.length) }));
            act(() => {
                fireEvent.keyDown(box, { key: 'Enter' });
            });

            expect(onChange).toHaveBeenLastCalledWith('\t- a tab-indented item\n');
        });

        it.each([
            ['Shift+Enter', { shiftKey: true }],
            ['Ctrl+Enter', { ctrlKey: true }],
        ])('writes only a line break on %s too', (_name, keys) => {
            const { view, box, onChange } = renderEditor({ defaultValue: '\t- a tab-indented item' });

            act(() => view.dispatch({ selection: EditorSelection.cursor(view.state.doc.length) }));
            act(() => {
                fireEvent.keyDown(box, { key: 'Enter', ...keys });
            });

            expect(onChange).toHaveBeenLastCalledWith('\t- a tab-indented item\n');
        });

        it('keeps the spaces after the cursor, and a line of only a tab, on Shift+Enter', () => {
            const { view, box, onChange } = renderEditor({ defaultValue: 'a  b\n\t' });
            const shiftEnter = () =>
                act(() => {
                    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
                });

            act(() => view.dispatch({ selection: EditorSelection.cursor(1) }));
            shiftEnter();
            expect(onChange).toHaveBeenLastCalledWith('a\n  b\n\t');

            act(() => view.dispatch({ selection: EditorSelection.cursor(view.state.doc.length) }));
            shiftEnter();
            expect(onChange).toHaveBeenLastCalledWith('a\n  b\n\t\n');
        });

        it('pastes exactly what was copied: an address over a selection stays an address, and CRLF stays CRLF', () => {
            const { view, box, onChange } = renderEditor({ defaultValue: 'see the docs' });
            const paste = (text: string) =>
                act(() => {
                    fireEvent.paste(box, { clipboardData: { getData: (type: string) => (type === 'text/plain' ? text : '') } });
                });

            select(view, 'the docs');
            paste('https://example.com/docs');
            expect(onChange).toHaveBeenLastCalledWith('see https://example.com/docs');

            paste('\r\none\r\ntwo');
            expect(onChange).toHaveBeenLastCalledWith('see https://example.com/docs\r\none\r\ntwo');
        });

        it('takes a new value from the app without reporting it back, and posts it', () => {
            function Host() {
                const [value, setValue] = useState('first');

                return (
                    <form>
                        <MarkdownEditor aria-label="Instructions" name="instructions" value={value} onChange={setValue} />
                        <button type="button" onClick={() => setValue('second\r\nline')}>
                            Load
                        </button>
                    </form>
                );
            }
            const { container } = render(<Host />);
            const { view } = textBox();
            const form = container.querySelector('form')!;

            fireEvent.click(screen.getByRole('button', { name: 'Load' }));

            expect(view.state.doc.toString()).toBe('second\r\nline');
            expect(posted(form)).toBe('second\r\nline');

            act(() => view.dispatch({ selection: EditorSelection.cursor(view.state.doc.length) }));
            type(view, '!');

            expect(posted(form)).toBe('second\r\nline!');
        });

        it('does not call onChange when the value comes from the app', () => {
            const onChange = vi.fn();
            const { rerender } = render(<MarkdownEditor aria-label="Instructions" value="one" onChange={onChange} />);

            rerender(<MarkdownEditor aria-label="Instructions" value="two" onChange={onChange} />);

            expect(textBox().view.state.doc.toString()).toBe('two');
            expect(onChange).not.toHaveBeenCalled();
        });

        it('takes a shorter value from the app while the cursor is past its end', () => {
            const { rerender } = render(<MarkdownEditor aria-label="Instructions" value="a long first text" onChange={() => {}} />);
            const { view } = textBox();

            act(() => view.dispatch({ selection: EditorSelection.cursor(view.state.doc.length) }));
            rerender(<MarkdownEditor aria-label="Instructions" value="short" onChange={() => {}} />);

            expect(view.state.doc.toString()).toBe('short');
            expect(view.state.selection.main.head).toBe(5);
        });

        it('shows and posts only the text the app takes, when the app holds it', () => {
            function Capped() {
                const [value, setValue] = useState('fixed');

                return (
                    <form>
                        <MarkdownEditor aria-label="Instructions" name="instructions" value={value} onChange={(next) => setValue(next.slice(0, 7))} />
                    </form>
                );
            }
            const { container } = render(<Capped />);
            const { view } = textBox();
            const form = container.querySelector('form')!;

            act(() => view.dispatch({ selection: EditorSelection.cursor(5) }));
            type(view, '!');
            type(view, '!');
            type(view, '!');

            expect(view.state.doc.toString()).toBe('fixed!!');
            expect(posted(form)).toBe('fixed!!');
        });

        it('keeps its value when the app does not take a change', () => {
            const { view, form, onChange } = renderEditor({ value: 'fixed' });

            act(() => view.dispatch({ selection: EditorSelection.cursor(5) }));
            type(view, '!');

            expect(onChange).toHaveBeenLastCalledWith('fixed!');
            expect(view.state.doc.toString()).toBe('fixed');
            expect(posted(form)).toBe('fixed');
        });

        it('goes back to its first text when its form is reset, as a textarea does, and says so', () => {
            const { form, view, onChange } = renderEditor({ defaultValue: 'first' });

            act(() => view.dispatch({ selection: EditorSelection.cursor(5) }));
            type(view, ' edited');
            expect(posted(form)).toBe('first edited');

            act(() => form.reset());

            expect(posted(form)).toBe('first');
            expect(view.state.doc.toString()).toBe('first');
            expect(onChange).toHaveBeenLastCalledWith('first');
        });

        it('asks the app for defaultValue when its form is reset and the app holds the text', () => {
            function Host() {
                const [value, setValue] = useState('saved');

                return (
                    <form>
                        <MarkdownEditor aria-label="Instructions" name="instructions" value={value} defaultValue="saved" onChange={setValue} />
                    </form>
                );
            }
            const { container } = render(<Host />);
            const { view } = textBox();
            const form = container.querySelector('form')!;

            act(() => view.dispatch({ selection: EditorSelection.cursor(5) }));
            type(view, ' and a draft');
            expect(posted(form)).toBe('saved and a draft');

            act(() => form.reset());

            expect(view.state.doc.toString()).toBe('saved');
            expect(posted(form)).toBe('saved');
        });

        it('posts nothing when disabled, as a disabled field does not, and posts when read-only', () => {
            const disabled = renderEditor({ defaultValue: 'kept', disabled: true });

            expect(new FormData(disabled.form).has('instructions')).toBe(false);
            disabled.unmount();

            const readOnly = renderEditor({ defaultValue: 'kept', readOnly: true });

            expect(posted(readOnly.form)).toBe('kept');
        });

        it('has no hidden input without a name', () => {
            const { container } = render(<MarkdownEditor aria-label="Instructions" defaultValue="x" />);

            expect(container.querySelector('input[type="hidden"]')).toBeNull();
        });
    });

    describe('the toolbar', () => {
        it('is an ARIA toolbar that controls the text box, with a button for each action', () => {
            const { box } = renderEditor();
            const toolbar = screen.getByRole('toolbar', { name: 'Formatting' });

            expect(toolbar).toHaveAttribute('aria-controls', box.id);
            expect(within(toolbar).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
                'Heading',
                'Bold',
                'Italic',
                'Bulleted list',
                'Numbered list',
                'Inline code',
                'Code block',
                'Link',
                'Diagram',
            ]);
            expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-keyshortcuts', 'Control+B');
            expect(screen.getByRole('button', { name: 'Italic' })).toHaveAttribute('title', 'Italic (Ctrl+I)');
        });

        it.each([
            ['Heading', 'Intro', '### Intro\nmake this bold'],
            ['Bold', 'this', 'Intro\nmake **this** bold'],
            ['Italic', 'this', 'Intro\nmake _this_ bold'],
            ['Bulleted list', 'Intro\nmake', '- Intro\n- make this bold'],
            ['Numbered list', 'Intro\nmake', '1. Intro\n2. make this bold'],
            ['Inline code', 'this', 'Intro\nmake `this` bold'],
            ['Code block', 'make this bold', 'Intro\n```\nmake this bold\n```'],
            ['Link', 'this', 'Intro\nmake [this](url) bold'],
            ['Diagram', 'bold', `Intro\nmake this bold\n${DIAGRAM_BLOCK}`],
        ])('%s works on the selection, and gives the focus back to the text', async (name, selected, expected) => {
            const { view, box, onChange, form } = renderEditor({ defaultValue: 'Intro\nmake this bold' });

            select(view, selected);
            await userEvent.click(screen.getByRole('button', { name }));

            expect(onChange).toHaveBeenLastCalledWith(expected);
            expect(posted(form)).toBe(expected);
            expect(document.activeElement).toBe(box);
        });

        it('keeps the focus in the text when a button is pressed with the mouse', () => {
            const { box } = renderEditor();

            box.focus();

            expect(fireEvent.mouseDown(screen.getByRole('button', { name: 'Bold' }))).toBe(false);
        });

        it('is one Tab stop, and the arrow keys, Home and End move along it, round at the ends', async () => {
            renderEditor();
            const buttons = within(screen.getByRole('toolbar')).getAllByRole('button');

            expect(buttons.filter((button) => button.tabIndex === 0)).toEqual([buttons[0]]);

            buttons[0].focus();
            await userEvent.keyboard('{ArrowRight}');
            expect(document.activeElement).toBe(buttons[1]);
            expect(buttons.filter((button) => button.tabIndex === 0)).toEqual([buttons[1]]);

            await userEvent.keyboard('{End}');
            expect(document.activeElement).toBe(buttons.at(-1));
            await userEvent.keyboard('{ArrowRight}');
            expect(document.activeElement).toBe(buttons[0]);
            await userEvent.keyboard('{ArrowLeft}');
            expect(document.activeElement).toBe(buttons.at(-1));
            await userEvent.keyboard('{Home}');
            expect(document.activeElement).toBe(buttons[0]);
        });

        it('runs from the keyboard: Tab onto it, Enter on a button', async () => {
            const { view, onChange } = renderEditor({ defaultValue: 'make this bold' });

            select(view, 'this');
            screen.getByRole('tab', { name: 'Write' }).focus();
            await userEvent.tab();
            expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Heading' }));
            await userEvent.keyboard('{ArrowRight}{Enter}');

            expect(onChange).toHaveBeenLastCalledWith('make **this** bold');
        });

        it('goes on to the text on Tab: the Write panel is no Tab stop of its own', async () => {
            const { box } = renderEditor({ defaultValue: 'x' });

            act(() => screen.getByRole('button', { name: 'Diagram' }).focus());
            await userEvent.tab();

            expect(document.activeElement).toBe(box);
        });

        it.each([{ disabled: true }, { readOnly: true }])('cannot be used when %o', (props) => {
            renderEditor({ defaultValue: 'x', ...props });

            for (const button of within(screen.getByRole('toolbar')).getAllByRole('button')) {
                expect(button).toBeDisabled();
            }
        });
    });

    describe('the shortcuts', () => {
        it.each([
            ['b', 'make **this** bold'],
            ['i', 'make _this_ bold'],
        ])('Ctrl+%s wraps the selection', (key, expected) => {
            const { view, box, onChange } = renderEditor({ defaultValue: 'make this bold' });

            select(view, 'this');
            act(() => {
                fireEvent.keyDown(box, { key, ctrlKey: true });
            });

            expect(onChange).toHaveBeenLastCalledWith(expected);
        });

        it('takes the bold off again with a second Ctrl+B, as one undo step each', () => {
            const { view, box, onChange } = renderEditor({ defaultValue: 'make this bold' });

            select(view, 'this');
            act(() => {
                fireEvent.keyDown(box, { key: 'b', ctrlKey: true });
                fireEvent.keyDown(box, { key: 'b', ctrlKey: true });
            });
            expect(onChange).toHaveBeenLastCalledWith('make this bold');

            act(() => {
                fireEvent.keyDown(box, { key: 'z', ctrlKey: true });
            });
            expect(onChange).toHaveBeenLastCalledWith('make **this** bold');
        });

        it('changes nothing in a read-only editor', () => {
            const { view, box, onChange } = renderEditor({ defaultValue: 'make this bold', readOnly: true });

            select(view, 'this');
            act(() => {
                fireEvent.keyDown(box, { key: 'b', ctrlKey: true });
                fireEvent.keyDown(box, { key: 'i', ctrlKey: true });
            });

            expect(onChange).not.toHaveBeenCalled();
            expect(view.state.doc.toString()).toBe('make this bold');
        });
    });

    describe('Write and Preview', () => {
        it('previews images as MarkdownPreview does, with the imageOrigins it is given', async () => {
            renderEditor({ defaultValue: '![a](http://127.0.0.2/a.png) ![b](http://127.0.0.3/b.png)', imageOrigins: ['http://127.0.0.2'] });

            await userEvent.click(screen.getByRole('tab', { name: 'Preview' }));

            const panel = screen.getByRole('tabpanel', { name: 'Preview' });

            expect([...panel.querySelectorAll('img')].map((image) => image.getAttribute('src'))).toEqual(['http://127.0.0.2/a.png']);
            expect(within(panel).getByRole('link', { name: 'b (127.0.0.3)' })).toBeInTheDocument();
        });

        it('shows the text drawn as markdown in Preview, without the toolbar, and keeps the editor as it was', async () => {
            const { view } = renderEditor({ defaultValue: '## Steps\n\n- run the **tests**' });

            await userEvent.click(screen.getByRole('tab', { name: 'Preview' }));

            const panel = screen.getByRole('tabpanel', { name: 'Preview' });

            expect(within(panel).getByRole('heading', { level: 2, name: 'Steps' })).toBeInTheDocument();
            expect(within(panel).getByText('tests').tagName).toBe('STRONG');
            expect(screen.queryByRole('toolbar')).toBeNull();
            expect(screen.queryByRole('textbox')).toBeNull();

            await userEvent.click(screen.getByRole('tab', { name: 'Write' }));

            expect(textBox().view).toBe(view);
            expect(screen.getByRole('toolbar')).toBeInTheDocument();
        });

        it('says there is nothing to preview when the text is blank', async () => {
            renderEditor({ defaultValue: ' \n ' });

            await userEvent.click(screen.getByRole('tab', { name: 'Preview' }));

            expect(screen.getByRole('tabpanel')).toHaveTextContent('Nothing to preview.');
        });

        it('previews what was typed since it opened', async () => {
            const { view } = renderEditor();

            type(view, '# Typed');
            await userEvent.click(screen.getByRole('tab', { name: 'Preview' }));

            expect(screen.getByRole('heading', { level: 1, name: 'Typed' })).toBeInTheDocument();
        });

        it('opens on Preview when asked, and the arrow keys move between the tabs', async () => {
            renderEditor({ defaultValue: 'Some *text*', defaultTab: 'preview' });

            expect(screen.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'true');

            screen.getByRole('tab', { name: 'Preview' }).focus();
            await userEvent.keyboard('{ArrowLeft}');

            expect(screen.getByRole('tab', { name: 'Write' })).toHaveAttribute('aria-selected', 'true');
        });

        it('lets a disabled or read-only editor show its preview', async () => {
            renderEditor({ defaultValue: '**kept**', disabled: true });

            await userEvent.click(screen.getByRole('tab', { name: 'Preview' }));

            expect(within(screen.getByRole('tabpanel', { name: 'Preview' })).getByText('kept').tagName).toBe('STRONG');
        });
    });

    describe('disabled and read-only', () => {
        it('cannot be edited or focused when disabled, and says so', () => {
            const { box, view } = renderEditor({ defaultValue: 'x', disabled: true });

            expect(box).toHaveAttribute('contenteditable', 'false');
            expect(box).toHaveAttribute('aria-disabled', 'true');
            expect(view.state.readOnly).toBe(true);
        });

        it('can be focused but not edited when read-only, and says so', () => {
            const { box, view } = renderEditor({ defaultValue: 'x', readOnly: true });

            expect(box).toHaveAttribute('contenteditable', 'true');
            expect(box).toHaveAttribute('aria-readonly', 'true');
            expect(box).not.toHaveAttribute('aria-disabled');
            expect(view.state.readOnly).toBe(true);
        });

        it('follows disabled and readOnly as they change', () => {
            const { rerender } = render(<MarkdownEditor aria-label="Instructions" defaultValue="x" disabled />);

            rerender(<MarkdownEditor aria-label="Instructions" defaultValue="x" />);

            const { box, view } = textBox();

            expect(box).toHaveAttribute('contenteditable', 'true');
            expect(box).not.toHaveAttribute('aria-disabled');
            expect(view.state.readOnly).toBe(false);
        });
    });

    describe('in a shadow root', () => {
        it('mounts CodeMirror in the root, with its styles in the root', () => {
            const { shadow, mount } = inShadow();

            render(<MarkdownEditor aria-label="Shadowed" defaultValue="# In a root" />, { container: mount });

            const content = shadow.querySelector<HTMLElement>('.cm-content')!;
            const view = EditorView.findFromDOM(content)!;
            // CodeMirror adopts a style sheet into the root where it can, and puts a <style> in it where it cannot.
            const styles = [
                ...[...shadow.querySelectorAll('style')].map((style) => style.textContent),
                ...(shadow.adoptedStyleSheets ?? []).flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText)),
            ].join('\n');

            expect(view.root).toBe(shadow);
            expect(styles).toMatch(/\.cm-scroller/);
            expect(styles).toMatch(/--markdown-editor-max-height/);
        });

        it('moves along the toolbar and the tabs with the arrow keys there, where document.activeElement is the host', async () => {
            const { shadow, mount } = inShadow();

            render(<MarkdownEditor aria-label="Shadowed" defaultValue="x" />, { container: mount });

            const buttons = [...shadow.querySelectorAll<HTMLElement>('[role="toolbar"] button')];

            buttons[0].focus();
            fireEvent.keyDown(buttons[0], { key: 'ArrowRight' });
            expect(shadow.activeElement).toBe(buttons[1]);
            fireEvent.keyDown(buttons[1], { key: 'End' });
            expect(shadow.activeElement).toBe(buttons.at(-1));

            const [write, preview] = shadow.querySelectorAll<HTMLElement>('[role="tab"]');

            write.focus();
            fireEvent.keyDown(write, { key: 'ArrowRight' });
            expect(shadow.activeElement).toBe(preview);
            expect(preview).toHaveAttribute('aria-selected', 'true');
        });

        it('formats there, from the toolbar and from the keyboard', () => {
            const { shadow, mount } = inShadow();
            const onChange = vi.fn();

            render(<MarkdownEditor aria-label="Shadowed" defaultValue="make this bold" onChange={onChange} />, { container: mount });

            const { box, view } = textBox('Shadowed', shadow);

            select(view, 'this');
            act(() => {
                fireEvent.keyDown(box, { key: 'b', ctrlKey: true });
            });
            expect(onChange).toHaveBeenLastCalledWith('make **this** bold');

            fireEvent.click(shadow.querySelector<HTMLElement>('[aria-label="Italic"]')!);
            expect(onChange).toHaveBeenLastCalledWith('make **_this_** bold');
            expect(shadow.activeElement).toBe(box);
        });
    });

    describe('characters that hide text or reorder it', () => {
        it('is tested with every code point the shared rule marks between two letters, in lines of at most 100', () => {
            // Every default-ignorable code point, bidirectional control and control character but tab and line feed.
            expect(EVERY_HIDDEN_CHARACTER).toHaveLength(4236);
            expect(EVERY_HIDDEN_LINE.flatMap((line) => line.codes)).toEqual(EVERY_HIDDEN_CHARACTER);
        });

        it.each(EVERY_HIDDEN_LINE)('draws each character the shared rule marks, $first to $last, as a dot named by its code point, as the code and diff views mark them', ({ codes, text }) => {
            const { container, view } = renderEditor({ defaultValue: text });
            const dots = [...container.querySelectorAll<HTMLElement>('.cm-specialChar')];

            expect(dots.map((dot) => codePoint(Number(dot.dataset.code)))).toEqual(codes.map(codePoint));
            // CodeMirror's placeholder: a control picture for a C0 control, a dot for any other.
            expect(dots.map((dot) => dot.textContent)).toEqual(codes.map((code) => (code < 0x20 ? String.fromCharCode(0x2400 + code) : '\u2022')));
            expect(dots.every((dot, index) => dot.title.startsWith(codePoint(codes[index]!)))).toBe(true);
            expect(dots.every((dot) => dot.getAttribute('aria-label') === dot.title)).toBe(true);
            // Drawn, not changed: the text keeps every character, and none of them is left in what the editor draws.
            expect(view.state.doc.toString()).toBe(text);
            expect(container.querySelector('.cm-content')!.textContent).not.toMatch(HIDDEN_CHARACTER);
        });

        it('draws a hidden character as a dot in a heading, a code span, a code block, a link and its address', () => {
            const { container } = renderEditor({
                defaultValue: [
                    '# Ticket \u202Etriage',
                    'Run `npm \u202Etest` first.',
                    '```sh\necho \u2066done\n```',
                    '[the \u200Bguide](https://example.com/do\u202Ecs) and <https://example.com/\u{E0041}>',
                ].join('\n\n'),
            });

            expect(dotTitles(container)).toEqual([
                'U+202E right-to-left override',
                'U+202E right-to-left override',
                'U+2066 left-to-right isolate',
                'U+200B zero width space',
                'U+202E right-to-left override',
                'U+E0041 tag “A”',
            ]);
        });

        it('draws a joiner or a selector as a dot unless it shapes a word or an emoji there, as the code and diff views do', () => {
            const { container } = renderEditor({
                // A family emoji, a red heart, a Persian word with a non-joiner, and then the same joiners inside Latin words.
                defaultValue: '\u{1F468}\u200D\u{1F469}\u200D\u{1F467} \u2764\uFE0F \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645 re\u200Dquires app\u200Croval x\uFE0Fy',
            });

            expect(dotTitles(container)).toEqual(['U+200D zero width joiner', 'U+200C zero width non-joiner', 'U+FE0F variation selector-16']);
        });

        it('marks a joiner again as the text round it changes', () => {
            const { container, view } = renderEditor({ defaultValue: '\u0645\u06CC\u200C\u062E' });

            expect(dotTitles(container)).toEqual([]);

            // The Arabic letter after the non-joiner becomes a Latin one: the joiner shapes nothing there.
            act(() => view.dispatch({ changes: { from: 3, to: 4, insert: 'x' } }));

            expect(dotTitles(container)).toEqual(['U+200C zero width non-joiner']);
        });

        it('marks a non-joiner at the start of a line until the line is joined after an Arabic letter, and again once it is split', () => {
            const { container, view } = renderEditor({ defaultValue: '\u0645\u06CC\n\u200C\u062E' });

            expect(dotTitles(container)).toEqual(['U+200C zero width non-joiner']);

            act(() => view.dispatch({ changes: { from: 2, to: 3 } }));

            expect(view.state.doc.toString()).toBe('\u0645\u06CC\u200C\u062E');
            expect(dotTitles(container)).toEqual([]);

            act(() => view.dispatch({ changes: { from: 2, insert: '\n' } }));

            expect(dotTitles(container)).toEqual(['U+200C zero width non-joiner']);
        });

        it('stops marking a joiner once the letter before it becomes an emoji, and marks it again once it is a letter', () => {
            const { container, view } = renderEditor({ defaultValue: 'see x\u200D\u{1F469} here' });

            expect(dotTitles(container)).toEqual(['U+200D zero width joiner']);

            act(() => view.dispatch({ changes: { from: 4, to: 5, insert: '\u{1F468}' } }));

            expect(dotTitles(container)).toEqual([]);

            act(() => view.dispatch({ changes: { from: 4, to: 6, insert: 'x' } }));

            expect(dotTitles(container)).toEqual(['U+200D zero width joiner']);
        });

        describe('a value from the app that changes a character past U+FFFF for another with the same high surrogate', () => {
            /** The code point of each dot the editor draws after its value goes from `first` to `second`. */
            function dotsAfter(first: string, second: string) {
                const { container, rerender, unmount } = render(<MarkdownEditor aria-label="Instructions" value={first} onChange={() => {}} />);

                rerender(<MarkdownEditor aria-label="Instructions" value={second} onChange={() => {}} />);

                try {
                    expect(textBox().view.state.doc.toString()).toBe(second);

                    return [...container.querySelectorAll<HTMLElement>('.cm-specialChar')].map((dot) => codePoint(Number(dot.dataset.code)));
                } finally {
                    unmount();
                }
            }

            it('names the new character, not the old one, when one tag character becomes another', () => {
                expect(dotsAfter('x \u{E0044} y', 'x \u{E0045} y')).toEqual(['U+E0045']);
            });

            it('names the new character when a tag character becomes a variation selector', () => {
                expect(dotsAfter('x \u{E0041} y', 'x \u{E0141} y')).toEqual(['U+E0141']);
            });

            it('draws no dot when a hidden character becomes one that shows', () => {
                // A Duployan format control becomes a Duployan letter, and a musical format control a musical symbol.
                expect(dotsAfter('x \u{1BCA0} y', 'x \u{1BC00} y')).toEqual([]);
                expect(dotsAfter('x \u{1D173} y', 'x \u{1D172} y')).toEqual([]);
            });

            it('draws a dot when a character that shows becomes a hidden one', () => {
                expect(dotsAfter('x \u{1BC00} y', 'x \u{1BCA0} y')).toEqual(['U+1BCA0']);
            });
        });
    });

    describe('labels', () => {
        it('words the toolbar, its titles, the tabs and the empty preview in the app’s language', async () => {
            const shortcut = vi.fn(FRENCH.shortcut);

            renderEditor({ labels: { ...FRENCH, shortcut }, defaultValue: ' ' });

            const toolbar = screen.getByRole('toolbar', { name: 'Mise en forme' });

            expect(within(toolbar).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
                'Titre',
                'Gras',
                'Italique',
                'Liste à puces',
                'Liste numérotée',
                'Code en ligne',
                'Bloc de code',
                'Lien',
                'Diagramme',
            ]);
            expect(screen.getByRole('button', { name: 'Gras' })).toHaveAttribute('title', 'Gras — Ctrl+B');
            expect(screen.getByRole('button', { name: 'Italique' })).toHaveAttribute('title', 'Italique — Ctrl+I');
            expect(screen.getByRole('button', { name: 'Titre' })).toHaveAttribute('title', 'Titre');
            expect(shortcut).toHaveBeenCalledWith('Gras', 'B', false);
            expect(screen.getByRole('tab', { name: 'Écrire' })).toHaveAttribute('aria-selected', 'true');

            await userEvent.click(screen.getByRole('tab', { name: 'Aperçu' }));

            expect(screen.getByRole('tabpanel', { name: 'Aperçu' })).toHaveTextContent('Rien à afficher.');
        });

        it('keeps the English of each word it is not given, and builds the shortcut title from the label it is', async () => {
            renderEditor({ labels: { bold: 'Gras', markdownPreview: { image: 'Illustration' } }, defaultValue: '![](http://127.0.0.3/x.png)' });

            expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'Gras' })).toHaveAttribute('title', 'Gras (Ctrl+B)');
            expect(screen.getByRole('button', { name: 'Italic' })).toHaveAttribute('title', 'Italic (Ctrl+I)');
            expect(screen.getByRole('button', { name: 'Link' })).toHaveAttribute('title', 'Link');

            await userEvent.click(screen.getByRole('tab', { name: 'Preview' }));

            expect(screen.getByRole('link', { name: 'Illustration (127.0.0.3)' })).toHaveAttribute('title', 'An image from 127.0.0.3, not loaded here');
            expect(screen.getByRole('tab', { name: 'Write' })).toBeInTheDocument();
        });

        it('gives the Preview tab its words, as MarkdownPreview’s labels', async () => {
            renderEditor({ labels: FRENCH, defaultValue: '![](http://127.0.0.3/x.png)' });

            await userEvent.click(screen.getByRole('tab', { name: 'Aperçu' }));

            expect(screen.getByRole('link', { name: 'Illustration (127.0.0.3)' })).toHaveAttribute('title', 'Une image de 127.0.0.3, non chargée ici');
        });

        it('inserts its own mermaid from the Diagram button, with the cursor at the end of its last line', async () => {
            const { view, onChange } = renderEditor({ labels: FRENCH });

            await userEvent.click(screen.getByRole('button', { name: 'Diagramme' }));

            const block = '```mermaid\nflowchart LR\n    A[Début] --> B[Fin]\n```';

            expect(onChange).toHaveBeenLastCalledWith(block);
            expect(view.state.selection.main.head).toBe(block.indexOf('B[Fin]') + 'B[Fin]'.length);
        });

        it('writes its own placeholder for a link’s address, selected to type over', async () => {
            const { view, onChange } = renderEditor({ labels: FRENCH, defaultValue: 'voir ceci' });

            select(view, 'ceci');
            await userEvent.click(screen.getByRole('button', { name: 'Lien' }));

            expect(onChange).toHaveBeenLastCalledWith('voir [ceci](adresse)');
            expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('adresse');

            select(view, 'voir');
            await userEvent.click(screen.getByRole('button', { name: 'Lien' }));

            expect(onChange).toHaveBeenLastCalledWith('[voir](adresse) [ceci](adresse)');
        });

        it('leaves CodeMirror alone when it is given a new labels object of the same words on each render', () => {
            const words = (): Partial<MarkdownEditorLabels> => ({ ...FRENCH, shortcut: (label, key, mac) => FRENCH.shortcut(label, key, mac) });
            const draw = (labels: Partial<MarkdownEditorLabels>) => (
                <form>
                    <MarkdownEditor aria-label="Instructions" name="instructions" defaultValue={'make this\rbold'} labels={labels} />
                </form>
            );
            const { container, rerender } = render(draw(words()));
            const { view } = textBox();
            const dot = container.querySelector('.cm-specialChar');

            select(view, 'this');

            const dispatch = vi.spyOn(view, 'dispatch');

            for (let n = 0; n < 3; n++) {
                rerender(draw(words()));
            }

            expect(dispatch).not.toHaveBeenCalled();
            expect(textBox().view).toBe(view);
            expect(container.querySelector('.cm-specialChar')).toBe(dot);
            expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('this');
        });

        it('names each character it draws as a dot in the app’s language, as its title and to a screen reader', () => {
            const { container } = renderEditor({ labels: FRENCH, defaultValue: 'a\rb\u200bc' });
            const dots = [...container.querySelectorAll('.cm-specialChar')];

            expect(dots.map((dot) => [dot.getAttribute('title'), dot.getAttribute('aria-label')])).toEqual([
                ['Caractère de contrôle U+000D', 'Caractère de contrôle U+000D'],
                ['Caractère de contrôle U+200B', 'Caractère de contrôle U+200B'],
            ]);
            expect(dots.map((dot) => dot.textContent)).toEqual(['\u240d', '\u2022']);
        });

        it('names each character it draws as a dot by its code point, and its name where it has one, when not given the word', () => {
            const text = String.fromCodePoint(...DRAWN_AS_DOTS);
            const bare = new EditorView({
                parent: document.body.appendChild(document.createElement('div')),
                state: EditorState.create({ doc: text, extensions: [EditorState.lineSeparator.of('\n'), highlightSpecialChars()] }),
            });
            const { container } = renderEditor({ defaultValue: `${text}a\u2068b${String.fromCodePoint(0xe0041)}` });
            const titles = dotTitles(container);

            try {
                // Every character CodeMirror draws as a dot, the editor draws too.
                expect(dotTitles(bare.dom)).toHaveLength(DRAWN_AS_DOTS.length);
                expect(titles.slice(0, DRAWN_AS_DOTS.length)).toEqual(DRAWN_AS_DOTS.map((code) => expect.stringMatching(new RegExp(`^${codePoint(code).replace('+', '\\+')}[ ,]`))));
                expect(titles).toContain('U+000D carriage return');
                expect(titles).toContain('U+202E right-to-left override');
                expect(titles).toContain('U+0007 control character');
                expect(titles.slice(DRAWN_AS_DOTS.length)).toEqual(['U+2068 first strong isolate', 'U+E0041 tag “A”']);
            } finally {
                bare.destroy();
            }
        });

        it('announces a deleted selection to a screen reader in the app’s language', () => {
            const { container, view, box } = renderEditor({ labels: FRENCH, defaultValue: 'make this bold' });

            select(view, 'this');
            act(() => {
                fireEvent.keyDown(box, { key: 'Backspace' });
            });

            expect(view.state.doc.toString()).toBe('make  bold');
            expect(container.querySelector('.cm-announced')).toHaveTextContent('Sélection supprimée');
        });

        it('follows its words as they change: the toolbar, the tabs, the dots already drawn and the announcement', () => {
            const { container, rerender, view, box } = renderEditor({ defaultValue: 'make this\rbold' });
            const withLabels = (labels: Partial<MarkdownEditorLabels>) =>
                rerender(
                    <form>
                        <MarkdownEditor aria-label="Instructions" name="instructions" defaultValue={'make this\rbold'} labels={labels} />
                    </form>,
                );
            const dot = container.querySelector('.cm-specialChar')!;

            expect(dot).toHaveAttribute('title', 'U+000D carriage return');

            // CodeMirror keeps a dot it has drawn while its character stays: the dot itself takes the new name.
            withLabels({ specialCharacter: FRENCH.specialCharacter });

            expect(container.querySelector('.cm-specialChar')).toBe(dot);
            expect(dot).toHaveAttribute('title', 'Caractère de contrôle U+000D');
            expect(dot).toHaveAttribute('aria-label', 'Caractère de contrôle U+000D');

            withLabels(FRENCH);

            expect(screen.getByRole('toolbar', { name: 'Mise en forme' })).toBeInTheDocument();
            expect(screen.getByRole('tab', { name: 'Écrire' })).toBeInTheDocument();
            expect(dotTitles(container)).toEqual(['Caractère de contrôle U+000D']);

            select(view, 'this');
            act(() => {
                fireEvent.keyDown(box, { key: 'Backspace' });
            });

            expect(container.querySelector('.cm-announced')).toHaveTextContent('Sélection supprimée');
        });
    });
});
