// A story's own Desktop and Mobile buttons, for a sample that changes shape with its width. CSS does
// the rest from `data-sg-width` on the story. Without JavaScript the buttons stay hidden, and the
// sample is a phone's width.

/** A desktop's width scrolls inside a narrow panel, which then has to take focus for the arrow keys. */
function fixFocus(sample: HTMLElement, name: string): void {
  if (sample.scrollWidth > sample.clientWidth) {
    sample.tabIndex = 0;
    sample.setAttribute('role', 'group');
    sample.setAttribute('aria-label', `${name}, scrolls sideways`);
  } else {
    for (const attribute of ['tabindex', 'role', 'aria-label']) sample.removeAttribute(attribute);
  }
}

export function initSampleWidths(app: HTMLElement): void {
  for (const control of app.querySelectorAll<HTMLElement>('[data-sg-widths]')) {
    const story = control.closest<HTMLElement>('[data-sg-width]');
    if (!story) continue;
    const buttons = [...control.querySelectorAll<HTMLElement>('[data-sg-choose-width]')];
    control.addEventListener('click', (event) => {
      const picked = buttons.find((button) => button.contains(event.target as Node));
      if (!picked) return;
      story.dataset.sgWidth = picked.dataset.sgChooseWidth;
      for (const button of buttons) button.setAttribute('aria-pressed', String(button === picked));
    });
    control.hidden = false;

    for (const canvas of story.querySelectorAll<HTMLElement>('.sg-canvas')) {
      const sample = canvas.parentElement!;
      const sizes = new ResizeObserver(() => fixFocus(sample, story.dataset.sgStory ?? ''));
      // The panel can change size, and so can what's in it.
      sizes.observe(sample);
      sizes.observe(canvas);
    }
  }
}
