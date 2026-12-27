// What the search finds, and what it says about each match. search-dialog.ts draws it.

/** A section that can be found: its names, and the text a reader sees in it. */
export interface Entry {
  title: string;
  group: string;
  text: string;
}

/** A piece of text, and whether it's one that was searched for. */
export interface Piece {
  text: string;
  match: boolean;
}

export interface Hit<T extends Entry> {
  entry: T;
  /** The words around the match, when it's only in the section's text. */
  snippet?: string;
}

/** One letter is in nearly every section's text, so it's looked for only in the names. */
const MIN_TEXT_LENGTH = 2;

/** About how much of a snippet comes before the match, and how long it is, in letters. */
const LEAD = 24;
const SNIPPET_LENGTH = 160;

/**
 * Drops case and accents, one letter for one, so that a position in the result is the same position
 * in the text. A letter that would become none or several stays as it is.
 */
function fold(text: string): string {
  return text.replace(/[^\0-\x7f]/g, plainLetter).toLowerCase();
}

function plainLetter(letter: string): string {
  const plain = letter.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return plain.length === 1 ? plain : letter;
}

/** The words of a query, ready to look for. */
export function queryWords(query: string): string[] {
  return fold(query.normalize('NFC')).split(/\s+/).filter(Boolean);
}

/** Whether a word is at the start of one in the text. */
function startsWord(text: string, word: string): boolean {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    if (at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1]!)) return true;
  }
  return false;
}

/** How good a match is, from 0 for the best, or nothing if a word is missing. */
function rank(entry: Entry, words: string[]): number | undefined {
  const title = fold(entry.title);
  if (title.startsWith(words.join(' '))) return 0;
  if (words.every((word) => startsWord(title, word))) return 1;
  if (words.every((word) => title.includes(word))) return 2;
  const names = `${title}\n${fold(entry.group)}`;
  if (words.every((word) => names.includes(word))) return 3;
  const text = fold(entry.text);
  const inText = (word: string) => word.length >= MIN_TEXT_LENGTH && text.includes(word);
  if (words.every((word) => names.includes(word) || inText(word))) return 4;
  return undefined;
}

/** The text around the first word that the section's names don't have. */
function snippetOf(entry: Entry, words: string[]): string {
  const names = fold(`${entry.title}\n${entry.group}`);
  const missing = words.find((word) => !names.includes(word))!;
  const at = fold(entry.text).indexOf(missing);
  // From the start of a word, so that none is cut in half.
  const space = at > LEAD ? entry.text.indexOf(' ', at - LEAD) : -1;
  const start = at <= LEAD ? 0 : space < 0 || space >= at ? at : space + 1;
  const cut = entry.text.slice(start, start + SNIPPET_LENGTH);
  return `${start > 0 ? '…' : ''}${cut}${start + SNIPPET_LENGTH < entry.text.length ? '…' : ''}`;
}

/** The sections that have every word of a query, best first, and in page order when they're equal. */
export function searchEntries<T extends Entry>(entries: readonly T[], query: string): Hit<T>[] {
  const words = queryWords(query);
  if (words.length === 0) return entries.map((entry) => ({ entry }));
  return entries
    .flatMap((entry) => {
      const score = rank(entry, words);
      return score === undefined ? [] : [{ entry, score }];
    })
    .toSorted((a, b) => a.score - b.score)
    .map(({ entry, score }) =>
      score < 4 ? { entry } : { entry, snippet: snippetOf(entry, words) },
    );
}

/** Splits text where the words of a query start and end in it. */
export function markWords(text: string, words: readonly string[]): Piece[] {
  const folded = fold(text);
  const marked = new Uint8Array(text.length);
  for (const word of words) {
    if (!word) continue;
    for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + word.length)) {
      marked.fill(1, at, at + word.length);
    }
  }
  const pieces: Piece[] = [];
  for (let from = 0, to = 0; from < text.length; from = to) {
    while (to < text.length && marked[to] === marked[from]) to++;
    pieces.push({ text: text.slice(from, to), match: marked[from] === 1 });
  }
  return pieces;
}
