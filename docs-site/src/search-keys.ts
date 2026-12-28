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
  // What the field has held, to tell an older search's results by.
  const typed = new Set<string>();

  /** Whether the results drawn are for the text in the field. */
  function current(): boolean {
    const text = field()?.value.trim();
    const said = dialog.querySelector('.pagefind-ui__message')?.textContent;
    if (!text || !said?.includes(text)) return false;
    // "config" also has "conf" in it, after letters are deleted.
    return ![...typed].some(
      (old) => old !== text && old.includes(text) && said.includes(old),
    );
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
      results.setAttribute('aria-label', 'Results');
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
    // An input method uses these keys too.
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const step = ({ ArrowDown: 1, ArrowUp: -1 } as const)[
      event.key as 'ArrowDown' | 'ArrowUp'
    ];
    if (step) {
      if (stops().length === 0) return moveAtStart(event, step);
      event.preventDefault();
      field()?.focus();
      move(step);
    } else if (event.key === 'Escape') {
      waiting = false;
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
      const text = field()?.value.trim();
      if (text) typed.add(text);
    },
    true,
  );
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
  // Only when the pointer moves, not when the list scrolls under it.
  dialog.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    const stop = (event.target as Element).closest<HTMLElement>(STOP);
    if (!stop || stop === lit) return;
    more = undefined;
    light(stop);
  });
  // Keeps focus in the field, also on a press between two rows.
  dialog.addEventListener('mousedown', (event) => {
    const target = event.target as Element;
    if (
      event.button === 0 &&
      target.closest(`.pagefind-ui__results, ${MORE}`)
    ) {
      event.preventDefault();
    }
  });

  const hints = document.querySelector<HTMLTemplateElement>('#search-keys');
  if (hints) {
    dialog
      .querySelector('.dialog-frame')
      ?.append(hints.content.cloneNode(true));
  }
  // Pagefind draws once the browser is idle, and again at each search. Only
  // elements are watched, so the attributes set here don't set it off.
  new MutationObserver(update).observe(dialog, {
    childList: true,
    subtree: true,
  });
  update();
}

const searchDialog =
  document.querySelector<HTMLDialogElement>('site-search dialog');
if (searchDialog && matchMedia('(hover: hover) and (pointer: fine)').matches) {
  searchKeys(searchDialog);
}
