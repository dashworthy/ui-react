import { createContext } from 'react';

/** Every word the preview writes itself, with its English. */
export type MarkdownPreviewLabels = {
    /** An image that is not loaded and has no alt text, as its link shows it before its host: `Image`. */
    image: string;
    /** The title of an image that is not loaded, by its host: `An image from cdn.example.com, not loaded here`. */
    imageNotLoaded: (host: string) => string;
    /** The footnotes' heading, for a screen reader, which also describes each reference to a note: `Footnotes`. An empty one gives the English, as remark-gfm reads it. */
    footnotes: string;
    /**
     * A note's link back to where it is cited, for a screen reader, by the
     * note's number and, for a note cited more than once, which citation:
     * `Back to reference 1`, then `Back to reference 1-2`.
     */
    backToReference: (reference: number, citation: number) => string;
    /** Above a diagram that cannot be drawn: `This diagram could not be drawn.` Below it, mermaid's own reason shows as it is, or one of the words below. */
    diagramFailed: string;
    /** A diagram given up on, by the seconds it was given: `This diagram took more than 10 seconds to draw.` */
    diagramTookTooLong: (seconds: number) => string;
    /** The frame diagrams are laid out in did not start in time, as on a page whose policy blocks its scripts: `The diagram frame did not start.` */
    frameDidNotStart: string;
    /** The frame was removed before it started: `The diagram frame was removed.` */
    frameRemoved: string;
    /** Mermaid did not start in the frame: `Mermaid did not start in the diagram frame.` */
    mermaidDidNotStart: string;
    /** The bundled mermaid cannot be put in the frame: `This version of mermaid cannot be put in the diagram frame: its script holds a script tag.` */
    mermaidHoldsScriptTag: string;
    /** Mermaid gave an error with no words: `Mermaid gave no reason.` */
    mermaidGaveNoReason: string;
};

export const PREVIEW_LABELS: MarkdownPreviewLabels = {
    image: 'Image',
    imageNotLoaded: (host) => `An image from ${host}, not loaded here`,
    footnotes: 'Footnotes',
    backToReference: (reference, citation) => `Back to reference ${reference}${citation > 1 ? `-${citation}` : ''}`,
    diagramFailed: 'This diagram could not be drawn.',
    diagramTookTooLong: (seconds) => `This diagram took more than ${seconds} seconds to draw.`,
    frameDidNotStart: 'The diagram frame did not start.',
    frameRemoved: 'The diagram frame was removed.',
    mermaidDidNotStart: 'Mermaid did not start in the diagram frame.',
    mermaidHoldsScriptTag: 'This version of mermaid cannot be put in the diagram frame: its script holds a script tag.',
    mermaidGaveNoReason: 'Mermaid gave no reason.',
};

/** The words of the preview an image or a diagram is drawn in. */
export const PreviewWords = createContext<MarkdownPreviewLabels>(PREVIEW_LABELS);
