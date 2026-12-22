/*
 * What the command filter matches: a command's words, its arguments, what it
 * does and its options. Kept apart from the list so it can be tested without
 * React.
 */

/** What the filter reads of a command. */
export type FilterableCommand = {
    program: string;
    command: string;
    args: string;
    about: string;
    options: string[];
};

/**
 * The words of a usage's arguments, each kept on one line when the usage
 * wraps: an option stays with its value, and a closing `…` with the word
 * before it.
 */
export function argWords(args: string): string[] {
    const words: string[] = [];

    for (const word of args.split(' ')) {
        const last = words.length - 1;

        if (last >= 0 && (word === '…' || /^<[^>]+>[\])…]*$/.test(word))) {
            words[last] += ' ' + word;
        } else {
            words.push(word);
        }
    }

    return words;
}

/**
 * The words of a filter, in lower case. A leading `--` is dropped, so
 * `--record` and `record` find the same commands.
 */
export function filterWords(query: string): string[] {
    return query
        .trim()
        .replace(/^--/, '')
        .toLowerCase()
        .split(/\s+/)
        .filter((word) => word !== '');
}

/** The options of a command that hold every word of the filter. */
export function matchingOptions(row: FilterableCommand, query: string): string[] {
    const words = filterWords(query);

    return words.length === 0
        ? []
        : row.options.filter((option) => words.every((word) => option.toLowerCase().includes(word)));
}

/**
 * Whether a command matches a filter: each word is found in its command, its
 * arguments, its description or its options, in any case. A filter that
 * starts with `-`, such as `--json`, looks in the options alone, so it finds
 * the commands that take it.
 */
export function matches(row: FilterableCommand, query: string): boolean {
    const fields = query.trim().startsWith('-')
        ? row.options
        : [row.program, row.command, row.args, row.about, ...row.options];
    const text = fields.join(' ').toLowerCase();

    return filterWords(query).every((word) => text.includes(word));
}
