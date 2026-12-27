// Runs the app around the stories (StyleGuide.astro), where the sidebar and the content each scroll
// on their own and the page itself never does:
//
// - marks the section being read in the sidebar, keeps that entry in view, and names the section in
//   the toolbar;
// - scrolls smoothly to a section picked in the sidebar, skipping most of the way to a far one;
// - keeps the address on the section being read, because browsers don't restore the scroll position
//   of anything but the page itself on a reload;
// - sends scrolling keys to the content, which the browser would otherwise send to the page;
// - closes the sidebar's drawer, on narrow windows, when a link in it is followed;
// - runs the buttons that draw a sample at a desktop's or a phone's width (sample-width.ts);
// - opens the search (search-dialog.ts), whose picks go the same way as the sidebar's.
//
// Without JavaScript the sidebar is still a list of links, and the drawer is a native popover.
import { INTRODUCTION } from './contents';
import { initSampleTheme } from './sample-theme';
import { initSampleWidths } from './sample-width';
import { initSearch } from './search-dialog';

/** The heading being read: the last one at or above `line`, or the first one. In page order. */
export function currentHeading<T extends { top: number }>(
  headings: readonly T[],
  line: number,
): T | undefined {
  return headings.findLast(({ top }) => top <= line) ?? headings[0];
}

/** How far below the content's top edge a heading counts as reached, in pixels. */
const READING_LINE = 200;

/** The part of a long jump that's scrolled, as a share of the content's height. */
const GLIDE = 0.5;

/**
 * How far to skip before scrolling smoothly to something `distance` pixels away, in a view `height`
 * pixels tall. Chrome takes longer the further it goes, up to 1.5 seconds, and nothing on the way can
 * be read. So a jump to somewhere well out of view skips to just short of it, on the side it comes
 * from, and only the end is scrolled.
 */
export function skipDistance(distance: number, height: number): number {
  if (Math.abs(distance) <= height * 1.5) return 0;
  return distance - Math.sign(distance) * height * GLIDE;
}

/** What a reader does to a page. */
const READER_INPUT = ['wheel', 'touchstart', 'pointerdown', 'keydown'];

const SCROLL_KEYS = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ']);

function initApp(app: HTMLElement): void {
  const main = app.querySelector<HTMLElement>('.sg-main');
  const sidebar = app.querySelector<HTMLElement>('.sg-sidebar');
  const list = app.querySelector<HTMLElement>('.sg-nav');
  if (!main || !sidebar || !list) return;

  const crumbGroup = app.querySelector<HTMLElement>('[data-sg-crumb-group]');
  const crumbTitle = app.querySelector<HTMLElement>('[data-sg-crumb-title]');
  // Not the groups' links, which go to the same place as their first section's.
  const entries = [...list.querySelectorAll<HTMLAnchorElement>('.sg-nav-link')].flatMap((link) => {
    // Not `link.hash`, which writes any letter outside ASCII as an escape.
    const heading = document.getElementById(link.getAttribute('href')!.slice(1));
    return heading ? [{ link, heading }] : [];
  });

  let current: (typeof entries)[number] | undefined;
  // The entry just clicked. It's marked at once and stays marked while the content scrolls to it,
  // so the highlight doesn't run through every section on the way.
  let target: (typeof entries)[number] | undefined;
  const reading = () => {
    const edge = main.getBoundingClientRect().top;
    const tops = entries.map((entry) => ({
      entry,
      top: entry.heading.getBoundingClientRect().top - edge,
    }));
    return currentHeading(tops, READING_LINE)?.entry;
  };

  const mark = () => {
    const read = reading();
    if (read === target) target = undefined;
    const next = target ?? read;
    if (!next || next === current) return;
    current?.link.removeAttribute('aria-current');
    next.link.setAttribute('aria-current', 'true');
    current = next;
    if (crumbGroup) crumbGroup.textContent = next.link.dataset.sgGroup ?? '';
    if (crumbTitle) crumbTitle.textContent = next.link.textContent.trim();
    revealInList(list, next.link);
  };

  let queued = false;
  const queueMark = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      mark();
    });
  };
  main.addEventListener('scroll', queueMark, { passive: true });
  new ResizeObserver(queueMark).observe(main);

  main.addEventListener('scrollend', () => {
    mark();
    // Not there yet, so this is the end of a long jump's skip, or of the scroll before this one. The
    // link has already set the address.
    if (target) return;
    // The introduction is the top of the page, so it needs no hash.
    const hash = current?.heading.id === INTRODUCTION.id ? '' : (current?.link.hash ?? '');
    if (hash !== location.hash) {
      history.replaceState(history.state, '', `${location.pathname}${location.search}${hash}`);
    }
  });
  // The reader took over before the scroll finished, or there was nothing to scroll.
  for (const type of READER_INPUT) {
    main.addEventListener(type, () => (target = undefined), { passive: true });
  }

  // The whole sidebar, because the name above the list links to the top of the page.
  sidebar.addEventListener('click', (event) => {
    const link = (event.target as Element).closest('a');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const entry = entries.find((candidate) => candidate.link.hash === link.hash);
    if (entry) {
      target = entry;
      mark();
      // The browser then follows the link, and scrolls the rest of the way.
      const distance = entry.heading.getBoundingClientRect().top - main.getBoundingClientRect().top;
      main.scrollBy({ top: skipDistance(distance, main.clientHeight), behavior: 'instant' });
    }
    if (sidebar.matches(':popover-open')) sidebar.hidePopover();
  });

  // A closed drawer has no size, so its list can't be scrolled until it opens.
  sidebar.addEventListener('toggle', () => {
    if (current && sidebar.matches(':popover-open')) revealInList(list, current.link);
  });

  // With focus nowhere in particular, these keys would scroll the page, which can't move.
  document.addEventListener('keydown', (event) => {
    if (document.activeElement !== document.body || !SCROLL_KEYS.has(event.key)) return;
    main.focus({ preventScroll: true });
  });

  // A window made wide enough for the sidebar while its drawer is open.
  matchMedia('(min-width: 60rem)').addEventListener('change', () => {
    if (sidebar.matches(':popover-open')) sidebar.hidePopover();
  });

  // Showing or hiding panels changes the height of everything above the section being read, so put
  // its heading back where it was. That would stop a jump half way, so finish one instead.
  const holdPlace = (update: () => void) => {
    if (target) {
      update();
      target.heading.scrollIntoView({ behavior: 'instant' });
      return;
    }
    const held = reading()?.heading;
    const before = held?.getBoundingClientRect().top ?? 0;
    update();
    const moved = (held?.getBoundingClientRect().top ?? 0) - before;
    if (main.scrollTop > 0) main.scrollBy({ top: moved, behavior: 'instant' });
  };

  initSampleTheme(app, holdPlace);
  // Only what's below its buttons moves, so there's no place to hold.
  initSampleWidths(app);
  initSearch(app, entries, ({ link }) => {
    // As if picked in the sidebar.
    link.click();
    // So that scrolling keys work, and Tab goes on from the section.
    main.focus({ preventScroll: true });
  });
  mark();

  // Only once the page and its fonts have settled, so a page opened at a section jumps there and
  // isn't left short of it when a font changes the height of the text above. A reader who has done
  // something in the meantime is left where they are.
  let readerActed = false;
  const listening = new AbortController();
  for (const type of READER_INPUT) {
    addEventListener(type, () => (readerActed = true), {
      capture: true,
      passive: true,
      signal: listening.signal,
    });
  }
  const settle = async () => {
    await document.fonts.ready;
    listening.abort();
    if (location.hash && !readerActed) {
      document.querySelector(':target')?.scrollIntoView({ behavior: 'instant' });
    }
    app.dataset.sgSmooth = '';
  };
  if (document.readyState === 'complete') void settle();
  else addEventListener('load', settle, { once: true });
}

/** Scrolls the sidebar's list, and nothing around it, just enough to show a link. */
function revealInList(list: HTMLElement, link: HTMLElement): void {
  const margin = 48;
  const box = list.getBoundingClientRect();
  const item = link.getBoundingClientRect();
  if (item.top < box.top + margin) list.scrollTop -= box.top + margin - item.top;
  else if (item.bottom > box.bottom - margin) list.scrollTop += item.bottom - box.bottom + margin;
}

const app = document.querySelector<HTMLElement>('.sg-app');
if (app) initApp(app);
