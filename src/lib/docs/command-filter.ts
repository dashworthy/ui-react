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

/** Whether a word of a usage is a value, such as `<text>` or `<dir>]`, read in one pass. */
function isValue(word: string): boolean {
    const close = word.indexOf('>');

    if (!word.startsWith('<') || close < 2) {
        return false;
    }

    for (let at = close + 1; at < word.length; at++) {
        if (!'])…'.includes(word[at]!)) {
            return false;
        }
    }

    return true;
}

/**
 * The words of a usage's arguments, each kept on one line when the usage
 * wraps: an option stays with its value, and a closing `…` with the word
 * before it. Any space splits words, such as a tab, a no-break space or a
 * line end, and the words are joined again by plain spaces.
 */
export function argWords(args: string): string[] {
    const words: string[] = [];

    for (const word of args.split(/\s+/)) {
        const last = words.length - 1;

        if (word === '') {
            continue;
        }

        if (last >= 0 && (word === '…' || isValue(word))) {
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

/** The options of a command that hold every word of the filter. Each option is lower-cased once, not once a word. */
export function matchingOptions(row: FilterableCommand, query: string): string[] {
    const words = filterWords(query);

    if (words.length === 0) {
        return [];
    }

    return row.options.filter((option) => {
        const lower = option.toLowerCase();

        return words.every((word) => lower.includes(word));
    });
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
