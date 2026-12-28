/**
 * Shows "Back to top" (BackToTop.astro) while the page's title is out of view,
 * so a page that fits its window never has it. The window scrolls, except in
 * the style guide, where only the content does.
 */
export function watchTitle(): void {
  const button = document.querySelector<HTMLElement>('.back-to-top');
  // Starlight's id for a page's title, which the style guide's has too. The
  // playground's is off screen, so its first row stands in.
  const title =
    document.querySelector('.playground .pane > header') ??
    document.getElementById('_top');
  if (!button || !title) return;

  new IntersectionObserver((entries) => {
    button.toggleAttribute('data-show', !entries.at(-1)?.isIntersecting);
  }).observe(title);

  button.addEventListener('click', () => {
    const scroller =
      document.querySelector('.sg-main') ?? document.documentElement;
    // Read on each click, so a change to the setting needs no reload.
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    scroller.scrollTo({ top: 0, behavior: reduce ? 'instant' : 'smooth' });
  });
}
