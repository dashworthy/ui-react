import type {
    HighlighterCore,
    ThemeRegistration,
    ThemedToken,
} from '@shikijs/core';

import { TERMINAL_PALETTE as P } from '../../components/docs/terminal';

/**
 * Shiki, loaded on demand in the browser, with one theme in the terminal
 * palette. Each language's grammar loads the first time a block uses it.
 * Only Shiki's core and its JavaScript regex engine are loaded: no bundled
 * themes, and no Oniguruma WASM.
 */
export const DOCS_THEME: ThemeRegistration = {
    name: 'docs-night',
    type: 'dark',
    colors: {
        'editor.background': P.background,
        'editor.foreground': P.plain,
    },
    settings: [
        { settings: { foreground: P.plain, background: P.background } },
        {
            scope: ['comment', 'punctuation.definition.comment'],
            settings: { foreground: P.comment, fontStyle: 'italic' },
        },
        {
            scope: [
                'entity.name.tag',
                'support.type.property-name',
                'meta.object-literal.key',
                'variable.other.property',
                'variable.other.object.property',
            ],
            settings: { foreground: P.sky },
        },
        {
            scope: [
                'string',
                'string.quoted',
                'string.template',
                'string.interpolated',
            ],
            settings: { foreground: P.green },
        },
        {
            scope: [
                'string.unquoted',
                'meta.flow-mapping',
                'meta.flow-sequence',
            ],
            settings: { foreground: P.plain },
        },
        {
            scope: ['constant.numeric', 'constant.language', 'constant.other'],
            settings: { foreground: P.amber },
        },
        {
            scope: [
                'keyword',
                'storage',
                'storage.type',
                'storage.modifier',
                'keyword.operator.new',
                'keyword.control',
                'punctuation.definition.block.sequence',
            ],
            settings: { foreground: P.violet },
        },
        {
            scope: ['keyword.operator'],
            settings: { foreground: P.muted },
        },
        {
            scope: [
                'entity.name.function',
                'support.function',
                'meta.function-call entity.name.function',
                'entity.name.command',
            ],
            settings: { foreground: P.sky },
        },
        {
            scope: [
                'entity.name.type',
                'entity.name.class',
                'support.type',
                'support.class',
                'entity.other.inherited-class',
            ],
            settings: { foreground: P.pink },
        },
        {
            scope: ['variable.parameter', 'variable.other.constant'],
            settings: { foreground: P.amber },
        },
        {
            scope: ['variable', 'variable.other'],
            settings: { foreground: P.plain },
        },
        {
            scope: ['punctuation', 'punctuation.separator', 'meta.brace'],
            settings: { foreground: P.muted },
        },
        {
            scope: ['markup.heading', 'entity.name.section'],
            settings: { foreground: P.sky, fontStyle: 'bold' },
        },
        {
            scope: ['markup.bold'],
            settings: { fontStyle: 'bold' },
        },
    ],
};

/** Short names a block may give, by name: a Map, so `constructor` names nothing. */
const aliases = new Map<string, string>([
    ['sh', 'shellscript'],
    ['bash', 'shellscript'],
    ['shell', 'shellscript'],
    ['zsh', 'shellscript'],
    ['yml', 'yaml'],
    ['md', 'markdown'],
    ['ts', 'typescript'],
    ['mts', 'typescript'],
    ['js', 'javascript'],
    ['mjs', 'javascript'],
    ['jsx', 'javascript'],
    ['py', 'python'],
]);

/** Each language a block may name, and where its grammar comes from. */
export const LANGUAGES: Record<string, () => Promise<unknown>> = {
    shellscript: () => import('@shikijs/langs/shellscript'),
    yaml: () => import('@shikijs/langs/yaml'),
    markdown: () => import('@shikijs/langs/markdown'),
    json: () => import('@shikijs/langs/json'),
    typescript: () => import('@shikijs/langs/typescript'),
    tsx: () => import('@shikijs/langs/tsx'),
    javascript: () => import('@shikijs/langs/javascript'),
    php: () => import('@shikijs/langs/php'),
    python: () => import('@shikijs/langs/python'),
};

/** The Shiki language a block's lang names, or null when the docs do not colour it. */
export function languageOf(lang: string): string | null {
    const name = aliases.get(lang) ?? lang;

    return Object.hasOwn(LANGUAGES, name) ? name : null;
}

let highlighter: Promise<HighlighterCore> | null = null;
const loaded = new Map<string, Promise<void>>();

/**
 * Shiki, made once. A load that fails, such as a chunk the network dropped,
 * is not kept: the next block tries again.
 */
function load(): Promise<HighlighterCore> {
    highlighter ??= (async () => {
        const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] =
            await Promise.all([
                import('@shikijs/core'),
                import('@shikijs/engine-javascript'),
            ]);

        return createHighlighterCore({
            themes: [DOCS_THEME],
            langs: [],
            engine: createJavaScriptRegexEngine(),
        });
    })().catch((error: unknown) => {
        highlighter = null;
        throw error;
    });

    return highlighter;
}

/** Shiki with a language's grammar loaded; a grammar that fails to load is tried again next time. */
async function withLanguage(name: string): Promise<HighlighterCore> {
    const shiki = await load();
    let ready = loaded.get(name);

    if (!ready) {
        ready = LANGUAGES[name]()
            .then((grammar) =>
                shiki.loadLanguage(
                    (
                        grammar as {
                            default: Parameters<HighlighterCore['loadLanguage']>[0];
                        }
                    ).default,
                ),
            )
            .catch((error: unknown) => {
                loaded.delete(name);
                throw error;
            });
        loaded.set(name, ready);
    }

    await ready;

    return shiki;
}

/**
 * Code as Shiki colours it, a list of tokens for each line, or null for a
 * language the docs do not colour. Lines may end in `\n`, `\r\n` or `\r`;
 * a line end at the very end makes no empty last line, as the plain code
 * shows none.
 */
export async function highlight(
    code: string,
    lang: string,
): Promise<ThemedToken[][] | null> {
    const name = languageOf(lang);

    if (name === null) {
        return null;
    }

    const text = code.replace(/\r\n?/g, '\n');
    const shiki = await withLanguage(name);
    const lines = shiki.codeToTokensBase(text, { lang: name, theme: 'docs-night' });

    if (text.endsWith('\n') && lines.at(-1)?.length === 0) {
        lines.pop();
    }

    return lines;
}
