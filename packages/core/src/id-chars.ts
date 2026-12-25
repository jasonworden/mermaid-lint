/**
 * The characters of an id, for the scanners that read ids from source text.
 *
 * JavaScript's `\w` and `\b` are ASCII-only, and mermaid's ids are not: a
 * flowchart node, a state, a sequence participant, a class, an ER entity, a
 * C4 element, a block and a gantt task may all be named in any script
 * (`可见的世界A`, `ノード`, `узел`, `café`). A scanner that reads ids with
 * `\w` takes the ASCII part of such a name for the whole id, so `可见的世界A`
 * was the node `A` and `A世界 --> A` a self-loop.
 *
 * @module id-chars
 */

/**
 * What stands for `\w` inside a character class: an ASCII word character, or
 * any character outside ASCII that is not white space. Write `[${ID_CHARS}]`
 * for one id character and `[${ID_CHARS}-]` to allow a hyphen too.
 *
 * The ranges are every UTF-16 code unit from U+0080 up, less the ones `\s`
 * matches (U+00A0, U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F,
 * U+3000 and U+FEFF), which mermaid reads as blanks between ids. That is
 * wider than any one grammar: a flowchart id takes letters but no combining
 * mark, digit or punctuation from outside ASCII, where a state or an ER
 * entity takes them all. The difference never shows, because mermaid rejects
 * a diagram with a character its grammar does not take, and a rejected
 * diagram's ids are read by nobody. `mermaid-behavior.test.ts` pins both
 * halves. A character outside the Basic Multilingual Plane is two code units,
 * both in range.
 */
export const ID_CHARS = String.raw`\w\u0080-\u009F\u00A1-\u167F\u1681-\u1FFF\u200B-\u2027\u202A-\u202E\u2030-\u205E\u2060-\u2FFF\u3001-\uFEFE\uFF00-\uFFFF`;

/**
 * What stands for `[A-Za-z_]` inside a character class: the first character
 * of a name that may not start with a digit.
 */
export const ID_START_CHARS = ID_CHARS.replace(String.raw`\w`, 'A-Za-z_');
