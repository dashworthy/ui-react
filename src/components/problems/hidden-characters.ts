/*
 | Bidi controls (U+202A to U+202E, U+2066 to U+2069, U+200E, U+200F, U+061C) and zero-width
 | characters (U+200B to U+200D, U+2060, U+FEFF). In a name or message a user wrote, they can turn
 | the rest of the line round, or make two names look the same, so the list shows them as marks.
 */
const HIDDEN = /[‪-‮⁦-⁩‎‏؜​-‍⁠﻿]/g;

/** `text` with each bidi control and zero-width character shown as a visible mark, such as `⟨U+202E⟩`. */
export function markHiddenCharacters(text: string): string {
    return text.replace(HIDDEN, (character) => `⟨U+${character.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}⟩`);
}
