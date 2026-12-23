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
                // The slices below this one, which export all their modules hold.
                'ArrowMarkers',
                'COMMAND_MODE_KEY',
                'Callout',
                'CodeBlock',
                'CommandCard',
                'CommandFilter',
                'Compare',
                'Connector',
                'CopyButton',
                'DIAGRAM_LINE',
                'DIAGRAM_LOOP',
                'DocsSearch',
                'DocsSidebar',
                'FieldTable',
                'FlowCanvas',
                'FlowDiagram',
                'HighlightedCode',
                'NodeMark',
                'OnThisPage',
                'PageFooter',
                'ProgressBar',
                'ShellCliProvider',
                'ShellCode',
                'ShellCommandLine',
                'ShellInline',
                'Step',
                'StepHeading',
                'Steps',
                'Term',
                'TermCards',
                'TutorialIntro',
                'TutorialProvider',
                'VersionSelect',
                'chunks',
                'commandTokens',
                'edgeLabel',
                'isShell',
                'nodeClasses',
                'parseFlow',
                'parseOpenGroups',
                'parseProgress',
                'progressKey',
                'shellCopyText',
                'sidebarKey',
                'useOpenGroups',
                'useProgress',
                'useShellCli',
                // The folder tree.
                'FolderTree',
                'parseTree',
                // Lanes.
                'Lanes',
                'parseLanes',
                // The terminal figure.
                'TerminalFigure',
                'parseTerminal',
                // Troubleshooting cards.
                'TroubleshootCards',
                'parseTroubleshoot',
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
