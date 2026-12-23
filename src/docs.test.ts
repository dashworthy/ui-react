import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as api from './docs';

describe('the docs entry', () => {
    it('names every export, so no module adds to it unseen', () => {
        // `export * from` would make public whatever a module later exports, such as an internal helper.
        expect(readFileSync(resolve(__dirname, 'docs.ts'), 'utf8')).not.toMatch(/^export \*/m);
    });

    it('exports exactly the public values', () => {
        expect(Object.keys(api).sort()).toEqual(
            [
                'Callout',
                'CommandFilter',
                'DocsLink',
                'DocsRouterProvider',
                'FieldTable',
                'FigureFrame',
                'OUTPUT_LEAD',
                'OutputLine',
                'TERMINAL_PALETTE',
                'TERMINAL_TOKEN_CLASSES',
                'Term',
                'TermCards',
                'TerminalPrefix',
                'TerminalWindow',
                'choiceClass',
                'choiceText',
                'lineStyle',
                'outputTokens',
                'specLines',
                'Step',
                'Steps',
                'useDocsRouter',
                'useStored',
                'writeStored',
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
