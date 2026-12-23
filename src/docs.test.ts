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
                // The page components: callout to version select.
                'Callout',
                'CommandFilter',
                'DocsSearch',
                'DocsSidebar',
                'FieldTable',
                'OnThisPage',
                'PageFooter',
                'ProgressBar',
                'Step',
                'StepHeading',
                'Steps',
                'Term',
                'TermCards',
                'TutorialIntro',
                'TutorialProvider',
                'VersionSelect',
                'parseOpenGroups',
                'parseProgress',
                'progressKey',
                'sidebarKey',
                'useOpenGroups',
                'useProgress',
                // Shell blocks.
                'ShellCliProvider',
                'ShellCode',
                'ShellCommandLine',
                'ShellInline',
                'chunks',
                'commandTokens',
                'isShell',
                'shellCopyText',
                'useShellCli',
                // Code blocks.
                'CodeBlock',
                'CopyButton',
                'HighlightedCode',
                // Comparisons.
                'Compare',
                // Command cards.
                'COMMAND_MODE_KEY',
                'CommandCard',
                // Diagrams.
                'ArrowMarkers',
                'Connector',
                'DIAGRAM_LINE',
                'DIAGRAM_LOOP',
                'FlowCanvas',
                'FlowDiagram',
                'NodeMark',
                'edgeLabel',
                'nodeClasses',
                'flowProblem',
                'parseFlow',
                'readFlow',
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
