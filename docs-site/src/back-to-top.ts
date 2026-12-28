/**
 * Shows "Back to top" (BackToTop.astro) while the page's title is out of view,
 * so a page that fits its window never has it. The style guide has its own,
 * from astro-lookbooklet.
 */
export function watchTitle(): void {
  const button = document.querySelector<HTMLElement>('.back-to-top');
  // Starlight's id for a page's title.
  const title = document.getElementById('_top');
  if (!button || !title) return;

  new IntersectionObserver((entries) => {
    button.toggleAttribute('data-show', !entries.at(-1)?.isIntersecting);
  }).observe(title);

  button.addEventListener('click', () => {
    // Read on each click, so a change to the setting needs no reload.
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.documentElement.scrollTo({
      top: 0,
      behavior: reduce ? 'instant' : 'smooth',
    });
  });
}
