/**
 * Inline script, run on every page: scrolls the sidebar so the current page's
 * link is in view. Starlight opens the groups that hold the current page but
 * restores the sidebar's last scroll position, so a link far down the list
 * (a rule page, an API reference page) stays out of sight after following a
 * link to it from the content. A link already in view is left alone, so the
 * sidebar does not jump while browsing from it.
 *
 * A string because Starlight's `head` option takes inline script content. It
 * must not depend on anything outside itself.
 */
export const SIDEBAR_CURRENT_SCRIPT = `
document.addEventListener('DOMContentLoaded', () => {
  const link = document.querySelector('#starlight__sidebar a[aria-current="page"]');
  if (!link) return;
  let pane = link.parentElement;
  while (pane && !(/auto|scroll/.test(getComputedStyle(pane).overflowY) && pane.scrollHeight > pane.clientHeight)) {
    pane = pane.parentElement;
  }
  // No scrolling pane: the sidebar fits, or is hidden behind the mobile menu.
  if (!pane || pane.clientHeight === 0) return;
  const box = pane.getBoundingClientRect();
  const at = link.getBoundingClientRect();
  // The topics sit above the list, and on a phone cover the top of the pane.
  const pinned = pane.querySelector('.starlight-sidebar-topics');
  let top = pinned ? pinned.getBoundingClientRect().bottom : box.top;
  // So does the title of the link's section, where it is sticky.
  const title = link.closest('.top-level > li')?.querySelector('summary');
  if (title && getComputedStyle(title).position === 'sticky') top += title.offsetHeight;
  if (at.top >= top && at.bottom <= box.bottom) return;
  pane.scrollTop += at.top - top - (box.bottom - top - at.height) / 2;
});
`.trim();
