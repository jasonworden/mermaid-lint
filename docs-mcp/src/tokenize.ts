// Turns text into index terms. The build and the Worker share it: a query
// finds a page only when both split and stem a word the same way.

/** Words that say nothing about which page to read, this project's name too. */
const STOP_WORDS = new Set(
  'mermaid mermaid-lint lint a an and are as at be but by can do does for from get how i if in into is it its me my of on or our so support supported supports that the then there this to use using was we what when where which who why will with you your'.split(
    ' ',
  ),
);

/** A word without its common English ending: `rules` and `rule` are one term. */
function trim(word: string): string {
  if (!/^[a-z]{4,}$/.test(word) || word.endsWith('ss')) return word;
  const cut = word.replace(
    /(?:ations?|ating|ated|ates?|ions?|ings?|ied|ies|ed|es|s|e|y)$/,
    '',
  );
  return cut.length >= 3 ? cut : word;
}

/**
 * Words that mean the same here, so a question in the asker's words finds the
 * page that uses the docs' word, on the right.
 */
const SYNONYMS = new Map(
  [
    ['configure', 'config'],
    ['setup', 'config'],
    ['suppress', 'ignore'],
    ['disable', 'ignore'],
    ['silence', 'ignore'],
    ['autofix', 'fix'],
    ['repair', 'fix'],
  ].map(([word = '', same = '']) => [trim(word), trim(same)]),
);

/** The index term for one lowercase word. */
function stem(word: string): string {
  const trimmed = trim(word);
  return SYNONYMS.get(trimmed) ?? trimmed;
}

/**
 * The index terms of `text`, in order. A name of several words
 * (`no-self-loop`, `lintMarkdown`) gives itself whole and each of its words.
 */
export function tokenize(text: string): string[] {
  const terms: string[] = [];
  for (const [name] of text.matchAll(/[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*/g)) {
    const words = name.split(/[-_]|(?<=[a-z0-9])(?=[A-Z])/);
    const whole = name.toLowerCase();
    if (words.length > 1 && !STOP_WORDS.has(whole)) terms.push(whole);
    for (const word of words) {
      const lower = word.toLowerCase();
      if (!STOP_WORDS.has(lower)) terms.push(stem(lower));
    }
  }
  return terms;
}
