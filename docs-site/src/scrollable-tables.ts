/**
 * Makes each Markdown table that is wider than its column a tab stop, so that
 * the arrow keys scroll it: Starlight scrolls a wide table sideways, and Safari
 * does not let the keyboard reach a scrolling box by itself. A table that fits
 * is left out, or every table would be an empty stop. Expressive Code does the
 * same for code blocks.
 */
export function watchTables(root: ParentNode = document): void {
  const update = (table: HTMLElement) => {
    if (table.scrollWidth > table.clientWidth) table.tabIndex = 0;
    else table.removeAttribute('tabindex');
  };
  const observer = new ResizeObserver((entries) => {
    for (const { target } of entries) update(target as HTMLElement);
  });
  for (const table of root.querySelectorAll<HTMLElement>(
    '.sl-markdown-content table',
  ))
    observer.observe(table);
}
