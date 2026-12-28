// Arrow keys for the search dialog. Focus stays in the field, and one highlight
// moves through what Pagefind draws: the combobox pattern,
// https://www.w3.org/WAI/ARIA/apg/patterns/combobox/. The markup is Pagefind's,
// so this only adds to it, and search works without what isn't found.

function searchKeys(dialog: HTMLDialogElement): void {
  const RESULT = 'a.pagefind-ui__result-link';
  const MORE = '.pagefind-ui__button';
  const STOP = `${RESULT}, ${MORE}`;

  const field = () =>
    dialog.querySelector<HTMLInputElement>('.pagefind-ui__search-input');
  const list = () => dialog.querySelector<HTMLElement>('.pagefind-ui__results');
  // The results in the order shown, then "Load more results".
  const stops = () => [
    ...(list()?.querySelectorAll<HTMLElement>(RESULT) ?? []),
    ...dialog.querySelectorAll<HTMLElement>(MORE),
  ];
  // A result has no link until its data arrives, in any order.
  const linkOf = (index: number) =>
    list()?.children[index]?.querySelector<HTMLElement>(RESULT);

  let lit: HTMLElement | undefined;
  // Enter was pressed before there was anything to open.
  let waiting = false;
  // Where the results asked for with "Load more results" start.
  let more: number | undefined;
  let ids = 0;
  // What the field held when the last search started, and the line that showed
  // it running.
  let searched: string | undefined;
  let running: string | undefined;
  // Where the mouse last was on the screen.
  let pointer = '';
  const hints = document.querySelector<HTMLTemplateElement>('#search-keys');
  let line: Element | null = null;

  // Pagefind waits for a pause in the typing, then searches for what the field
  // holds, and shows a line with no list until the results are in. Its wording
  // is no help: "37 results for config" has "result" in it.
  function noteSearch(): void {
    const message = dialog.querySelector('.pagefind-ui__message');
    const now = list() ? undefined : message?.textContent;
    if (now && now !== running) searched = field()?.value.trim();
    running = now ?? undefined;
  }

  /** Whether the results drawn are for the text in the field. */
  function current(): boolean {
    const text = field()?.value.trim();
    return !!text && searched === text;
  }

  function light(stop: HTMLElement | undefined, reveal = false): void {
    lit = stop;
    for (const each of stops()) {
      each.setAttribute('aria-selected', String(each === lit));
    }
    if (!lit) {
      field()?.removeAttribute('aria-activedescendant');
      return;
    }
    field()?.setAttribute('aria-activedescendant', lit.id);
    if (!reveal) return;
    const drawer = dialog.querySelector('.pagefind-ui__drawer');
    // The first one brings the count above it along.
    if (drawer && lit === stops()[0]) drawer.scrollTop = 0;
    else {
      // The whole row, of which the link may be only the title.
      const row = lit.closest(
        '.pagefind-ui__result-nested, .pagefind-ui__result-title',
      );
      (row ?? lit).scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
  }

  function option(stop: HTMLElement): void {
    stop.id ||= `search-option-${ids++}`;
    stop.setAttribute('role', 'option');
    // The arrow keys reach it, so Tab passes by.
    stop.tabIndex = -1;
  }

  /** Redoes the roles and the highlight, after Pagefind draws. */
  function update(): void {
    // The keys are the last row, whatever else is added to the dialog.
    if (line?.nextElementSibling) line.parentElement?.append(line);
    noteSearch();
    const input = field();
    if (!input) return;
    const results = list();
    const found = stops();
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', String(found.length > 0));
    if (results) {
      results.id = 'search-results';
      results.setAttribute('role', 'listbox');
      const name = hints?.dataset.results;
      if (name) results.setAttribute('aria-label', name);
      input.setAttribute('aria-controls', results.id);
      for (const each of results.querySelectorAll(`:not(${RESULT})`)) {
        each.setAttribute('role', 'none');
      }
      for (const each of found) option(each);
      const button = found.find((each) => each.matches(MORE));
      if (button) results.setAttribute('aria-owns', button.id);
      else results.removeAttribute('aria-owns');
    } else {
      input.removeAttribute('aria-controls');
    }

    const first = linkOf(0);
    if (!input.value.trim()) waiting = false;
    else if (waiting && current()) {
      if (first) {
        waiting = false;
        first.click();
      } else if (results && results.children.length === 0) {
        waiting = false;
      }
    }

    const added = more === undefined ? undefined : linkOf(more);
    if (added) {
      more = undefined;
      light(added, true);
    } else if (lit && found.includes(lit)) {
      light(lit);
    } else {
      light(more === undefined ? (first ?? undefined) : undefined);
    }
  }

  function move(step: 1 | -1): void {
    const found = stops();
    const at = lit ? found.indexOf(lit) : -1;
    const next = at < 0 && step < 0 ? found.length - 1 : at + step;
    more = undefined;
    light(found[(next + found.length) % found.length], true);
  }

  /** Down and Up with no results, among the pages to start from. */
  function moveAtStart(event: KeyboardEvent, step: 1 | -1): void {
    const input = field();
    const links = [
      ...dialog.querySelectorAll<HTMLElement>('.search-start a'),
    ].filter((link) => link.checkVisibility());
    const at = links.indexOf(event.target as HTMLElement);
    if (at < 0 && (event.target !== input || input?.value || step < 0)) return;
    const next = at + step;
    const to = next < 0 ? input : links[Math.min(next, links.length - 1)];
    if (!to) return;
    event.preventDefault();
    to.focus();
  }

  dialog.addEventListener('keydown', (event) => {
    // An input method uses these keys too. Safari sends the Enter that ends a
    // composition after it, and only the old key code tells.
    if (event.isComposing || event.keyCode === 229) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const step = ({ ArrowDown: 1, ArrowUp: -1 } as const)[
      event.key as 'ArrowDown' | 'ArrowUp'
    ];
    if (step) {
      if (stops().length === 0) return moveAtStart(event, step);
      event.preventDefault();
      field()?.focus();
      move(step);
    } else if (event.key === 'Enter' && event.target === field()) {
      event.preventDefault();
      if (current() && lit) lit.click();
      else waiting = !!field()?.value.trim();
    }
  });

  dialog.addEventListener(
    'input',
    () => {
      waiting = false;
      more = undefined;
    },
    true,
  );
  // Whoever has gone elsewhere isn't waiting to be taken to a result.
  dialog.addEventListener('focusout', (event) => {
    if (event.target === field()) waiting = false;
  });
  dialog.addEventListener('close', () => {
    waiting = false;
  });

  // Ahead of Pagefind's own listener, while the new results aren't drawn yet.
  dialog.addEventListener(
    'click',
    (event) => {
      const target = event.target as Element;
      if (target.closest(MORE)) more ??= list()?.children.length;
      // Starlight closes the dialog on a link, also one opened in a new tab.
      if (
        target.closest(RESULT) &&
        (event.metaKey || event.ctrlKey || event.shiftKey)
      ) {
        event.stopPropagation();
      }
    },
    true,
  );
  // Only when the mouse moves. WebKit also sends pointermove when rows scroll
  // under one at rest, so the place on the screen is compared, from before the
  // dialog opened too.
  document.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    const at = `${event.screenX},${event.screenY}`;
    if (at === pointer) return;
    pointer = at;
    const stop = (event.target as Element).closest<HTMLElement>(STOP);
    if (!dialog.open || !stop || stop === lit || !dialog.contains(stop)) return;
    more = undefined;
    light(stop);
  });
  // Keeps focus in the field, also on a press between two rows, or on the line
  // of keys.
  dialog.addEventListener('mousedown', (event) => {
    const target = event.target as Element;
    if (
      event.button === 0 &&
      target.closest(`.pagefind-ui__results, ${MORE}, .search-keys`)
    ) {
      event.preventDefault();
    }
  });

  const keys = hints?.content.firstElementChild?.cloneNode(true);
  if (keys instanceof Element) {
    line = keys;
    dialog.querySelector('.dialog-frame')?.append(line);
    // Starlight tidies up on the dialog's close event, however it closes.
    keys
      .querySelector('.search-close')
      ?.addEventListener('click', () => dialog.close());
  }
  // Pagefind draws once the browser is idle, and again at each search: a search
  // started during another only changes the line's text. Attributes aren't
  // watched, so the ones set here don't set it off.
  new MutationObserver(update).observe(dialog, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  update();
}

const searchDialog =
  document.querySelector<HTMLDialogElement>('site-search dialog');
if (searchDialog && matchMedia('(hover: hover) and (pointer: fine)').matches) {
  searchKeys(searchDialog);
}
