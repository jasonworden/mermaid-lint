// The search: a dialog that lists the page's sections, and the buttons and the keys, ⌘K or Ctrl+K,
// that open it. search.ts does the matching.
//
// Focus stays in the text box, and the arrow keys move a highlight through the list, so typing always
// works. That's the combobox pattern: https://www.w3.org/WAI/ARIA/apg/patterns/combobox/
import { type Hit, markWords, queryWords, searchEntries } from './search';

/** A section's entry in the sidebar, and its heading, or the introduction itself. */
interface Section {
  link: HTMLAnchorElement;
  heading: HTMLElement;
}

interface SearchEntry<T extends Section> {
  section: T;
  title: string;
  group: string;
  text: string;
}

/** The text a reader sees in a section. The names of the panels aren't part of it. */
function textOf({ heading }: Section): string {
  const story = heading.closest('.sg-story');
  const parts = story
    ? [
        ...story.querySelectorAll<HTMLElement>(
          ':scope > :not(.sg-title, .sg-widths, .sg-panels), .sg-sample',
        ),
      ]
    : [heading];
  return (
    parts
      // Only the theme that shows, because a pick goes to what was found.
      .filter((part) => part.checkVisibility())
      .map((part) => part.innerText)
      .join(' ')
      .normalize('NFC')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function element(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
  const made = document.createElement(tag);
  made.className = className;
  made.append(...children);
  return made;
}

const marked = (text: string, words: string[]) =>
  markWords(text, words).map((piece) =>
    piece.match ? element('mark', 'sg-search-mark', piece.text) : piece.text,
  );

/** Wires the search up. `pick` goes to a section, once the dialog has closed. */
export function initSearch<T extends Section>(
  app: HTMLElement,
  sections: readonly T[],
  pick: (section: T) => void,
): void {
  const dialog = app.querySelector<HTMLDialogElement>('[data-sg-search]');
  const input = dialog?.querySelector<HTMLInputElement>('.sg-search-input');
  const list = dialog?.querySelector<HTMLElement>('.sg-search-list');
  const status = dialog?.querySelector<HTMLElement>('.sg-search-status');
  if (!dialog || !input || !list || !status) return;
  const buttons = app.querySelectorAll<HTMLElement>('[data-sg-search-open]');

  let entries: SearchEntry<T>[] = [];
  let options: { element: HTMLElement; section: T }[] = [];
  let active = -1;

  /** Moves the highlight, which is what Enter picks. */
  function activate(index: number, reveal = true): void {
    options[active]?.element.setAttribute('aria-selected', 'false');
    active = index;
    const option = options[active]?.element;
    if (!option) {
      input!.removeAttribute('aria-activedescendant');
      return;
    }
    option.setAttribute('aria-selected', 'true');
    input!.setAttribute('aria-activedescendant', option.id);
    // The first one brings the group's name above it along.
    if (reveal && active === 0) list!.scrollTop = 0;
    else if (reveal) option.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }

  function drawOption({ entry, snippet }: Hit<SearchEntry<T>>, words: string[]): HTMLElement {
    const option = element(
      'div',
      'sg-search-option',
      element('span', 'sg-search-title', ...marked(entry.title, words)),
    );
    // With no search the group's name is above its sections.
    if (words.length > 0 && entry.group) {
      option.append(' ', element('span', 'sg-search-in', ...marked(entry.group, words)));
    }
    if (snippet) option.append(' ', element('span', 'sg-search-text', ...marked(snippet, words)));
    option.id = `sg-search-option-${options.length}`;
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    options.push({ element: option, section: entry.section });
    return option;
  }

  /** Every section under its group's name, as in the sidebar. */
  function drawAll(hits: Hit<SearchEntry<T>>[]): HTMLElement[] {
    const drawn: HTMLElement[] = [];
    let box: HTMLElement | undefined;
    let name: string | undefined;
    for (const hit of hits) {
      const { group } = hit.entry;
      if (!group) {
        drawn.push(drawOption(hit, []));
        continue;
      }
      if (!box || group !== name) {
        const label = element('div', 'sg-search-group-name', group);
        label.id = `sg-search-group-${drawn.length}`;
        label.setAttribute('role', 'presentation');
        box = element('div', 'sg-search-group', label);
        box.setAttribute('role', 'group');
        box.setAttribute('aria-labelledby', label.id);
        name = group;
        drawn.push(box);
      }
      box.append(drawOption(hit, []));
    }
    return drawn;
  }

  function search(): void {
    const query = input!.value.trim();
    const words = queryWords(query);
    const hits = searchEntries(entries, query);
    options = [];
    active = -1;
    list!.replaceChildren(
      ...(words.length > 0 ? hits.map((hit) => drawOption(hit, words)) : drawAll(hits)),
    );
    const found = hits.length > 0;
    list!.hidden = !found;
    input!.setAttribute('aria-expanded', String(found));
    // Seen only when there's nothing else to see, and read out after each change to the search.
    status!.classList.toggle('sg-sr', found);
    status!.textContent = !found
      ? `No sections match “${query}”.`
      : words.length > 0
        ? `${hits.length} ${hits.length === 1 ? 'section' : 'sections'}`
        : '';
    activate(found ? 0 : -1);
  }

  function open(): void {
    // Now, because what the samples show depends on the theme picked, and some are drawn late.
    entries = sections.map((section) => ({
      section,
      title: section.link.textContent.trim().normalize('NFC'),
      group: (section.link.dataset.sgGroup ?? '').normalize('NFC'),
      text: textOf(section),
    }));
    input!.value = '';
    fit();
    dialog!.showModal();
    input!.focus();
    search();
  }

  function choose(index: number): void {
    const option = options[index];
    if (!option) return;
    dialog!.close();
    pick(option.section);
  }

  // A phone's keyboard covers the page without making it smaller, so the dialog is told how much is
  // left. Not while zoomed in, which also makes this smaller.
  const view = window.visualViewport;
  function fit(): void {
    if (view && view.scale === 1) {
      dialog!.style.setProperty('--sg-search-room', `${view.height}px`);
    } else {
      dialog!.style.removeProperty('--sg-search-room');
    }
  }
  view?.addEventListener('resize', () => {
    if (dialog.open) fit();
  });

  input.addEventListener('input', search);
  input.addEventListener('keydown', (event) => {
    // An input method uses these keys too.
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && options.length > 0) {
      event.preventDefault();
      activate((active + step + options.length) % options.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(active);
    }
  });

  const optionAt = (event: Event) => {
    const target = (event.target as Element).closest('.sg-search-option');
    return options.findIndex((option) => option.element === target);
  };
  // Only when the pointer moves, not when the list moves under it.
  list.addEventListener('pointermove', (event) => {
    const index = optionAt(event);
    if (event.pointerType === 'mouse' && index >= 0 && index !== active) activate(index, false);
  });
  // Keeps focus in the text box.
  list.addEventListener('mousedown', (event) => event.preventDefault());
  list.addEventListener('click', (event) => choose(optionAt(event)));

  dialog.querySelector('.sg-search-close')?.addEventListener('click', () => dialog.close());
  // What's in the dialog covers it, so a click on the dialog itself is one outside.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  // Focus goes back to the button that opened it. When that was in the drawer, which closes as the
  // dialog opens, there's nothing to go back to.
  dialog.addEventListener('close', () => {
    const focused = document.activeElement;
    if (!focused || focused === document.body || !focused.checkVisibility()) {
      app.querySelector<HTMLElement>('.sg-menu')?.focus();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey)) return;
    if (event.shiftKey || event.altKey) return;
    // Another dialog is open, such as one of a sample's.
    if (!dialog.open && document.querySelector(':modal')) return;
    event.preventDefault();
    if (event.repeat) return;
    if (dialog.open) dialog.close();
    else open();
  });

  const apple = /Mac|iPhone|iPad/.test(navigator.platform);
  for (const key of app.querySelectorAll('[data-sg-search-key]')) {
    key.textContent = apple ? '⌘ K' : 'Ctrl K';
  }
  for (const button of buttons) {
    button.addEventListener('click', open);
    button.hidden = false;
  }
}
