/**
 * Invented people for stories and tests to show as sample users. Each name
 * was made up for this list, not taken from anyone, so sample data names no
 * real person. Take a name from here rather than writing one in:
 * `src/sample-data.test.ts` reads every file under `src` and `.storybook` but
 * itself, and fails on a full name that is neither on this list nor one of its
 * UI labels.
 */
export const SAMPLE_PEOPLE = [
    'Mira Quellbrook',
    'Tobin Ashgrove',
    'Nell Farrowmere',
    'Orrin Vantwell',
    'Pia Hollowmarsh',
    'Dax Wrenfield',
    'Ivo Thistlecombe',
    'Lark Ombershaw',
    'Sefa Corrigale',
    'Juno Fenwhistle',
] as const;

/**
 * An invented person with a long, hyphenated name, for a story that shows how
 * a long name wraps. It is apart from `SAMPLE_PEOPLE`, as the grid stories
 * take their rows from that list in turn.
 */
export const SAMPLE_LONG_NAME = 'Maximilian Thistlecombe-Hollowmarsh';

/** A sample person's first name, as a filter or an email address takes it. */
export function firstNameOf(name: string): string {
    return name.split(' ')[0];
}
