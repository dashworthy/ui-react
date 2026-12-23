import { describe, expect, it } from 'vitest';
import * as api from './docs';

describe('the docs entry', () => {
    it('exports exactly the public values', () => {
        expect(Object.keys(api).sort()).toEqual(
            [
                'DocsLink',
                'DocsRouterProvider',
                'FigureFrame',
                'OUTPUT_LEAD',
                'OutputLine',
                'TERMINAL_PALETTE',
                'TERMINAL_TOKEN_CLASSES',
                'TerminalPrefix',
                'TerminalWindow',
                'choiceClass',
                'choiceText',
                'lineStyle',
                'outputTokens',
                'specLines',
                'useDocsRouter',
                'useStored',
                'writeStored',
                'Callout',
                'CommandFilter',
                'FieldTable',
                'Step',
                'Steps',
                'Term',
                'TermCards',
                'PageFooter',
                'ProgressBar',
                'StepHeading',
                'TutorialIntro',
                'TutorialProvider',
                'parseProgress',
                'progressKey',
                'useProgress',
                'OnThisPage',
                'DocsSidebar',
                'parseOpenGroups',
                'sidebarKey',
                'useOpenGroups',
                'DocsSearch',
                'VersionSelect',
            ].sort(),
        );
    });

    it('keeps the test helper, the animation hooks and helpers, and the JSON colourer out', () => {
        const internal = ['resetStored', 'END', 'progress', 'rise', 'paint', 'typed', 'Caret'];
        const forTheDocsOwnComponents = ['useReveal', 'stateOf', 'isAnimated', 'useScrollIn', 'jsonTokens'];

        for (const name of [...internal, ...forTheDocsOwnComponents]) {
            expect(api, name).not.toHaveProperty(name);
        }
    });
});
