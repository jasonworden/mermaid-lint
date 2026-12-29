/**
 * Searching a line from many places on it, in one pass.
 *
 * @module forward-index
 */

/**
 * `line.indexOf(text, from)` for a scan that only moves forward. A text is
 * searched for again only once the scan has passed the last one found, and
 * never again once none is left, so asking from every place on a line costs
 * one pass over it rather than one each.
 */
export function forwardIndexOf(
  line: string,
): (text: string, from: number) => number {
  const found = new Map<string, number>();
  return (text, from) => {
    const last = found.get(text);
    if (last !== undefined && (last === -1 || last >= from)) return last;
    const at = line.indexOf(text, from);
    found.set(text, at);
    return at;
  };
}
