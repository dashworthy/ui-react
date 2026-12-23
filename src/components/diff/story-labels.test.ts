import { describe, expect, it } from 'vitest';
import * as codeStories from '../code/code-view.stories';
import * as diffStories from './diff-view.stories';

/** The version a flow says it is, from a `version:` line at its top level. */
const versionHeld = (text: string) => /^version: (\d+)\r?$/m.exec(text)?.[1];
/** The version a label names, such as 7 in "v7 (copy)". */
const versionNamed = (label: string) => /\bv(\d+)\b/.exec(label)?.[1];
const EMPTY = /^(empty|nothing|no file)$/;

type Args = Record<string, unknown>;

/** Each story's arguments, merged over its file's own. */
function storyArgs(stories: Record<string, unknown>): [string, Args][] {
    const meta = stories.default as { args?: Args };

    return Object.entries(stories)
        .filter(([name]) => name !== 'default')
        .map(([name, story]) => [name, { ...meta.args, ...(story as { args?: Args }).args }]);
}

describe('the code and diff stories', () => {
    it('label each side of a diff as what it holds: its version, or empty', () => {
        const wrong = storyArgs(diffStories).flatMap(([name, args]) =>
            (['old', 'new'] as const).flatMap((side) => {
                const text = args[`${side}Text`] as string;
                const label = args[`${side}Label`] as string;
                const held = versionHeld(text);
                const named = versionNamed(label);

                if (text === '' ? !EMPTY.test(label) : EMPTY.test(label)) {
                    return [`${name}, ${side}: "${label}" for ${text === '' ? 'an empty text' : 'a text with lines'}`];
                }

                return held && named && held !== named ? [`${name}, ${side}: "${label}" for version ${held}`] : [];
            }),
        );

        expect(wrong).toEqual([]);
    });

    it('label code with the version it holds', () => {
        const wrong = storyArgs(codeStories).flatMap(([name, args]) => {
            const held = versionHeld(args.code as string);
            const named = versionNamed(args.label as string);

            return held && named && held !== named ? [`${name}: "${args.label as string}" for version ${held}`] : [];
        });

        expect(wrong).toEqual([]);
    });
});
