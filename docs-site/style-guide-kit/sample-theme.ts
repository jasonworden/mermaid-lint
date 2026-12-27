// The toolbar's Samples control, which picks the theme panels every sample shows.
//
// It starts on Both. There's only room for that beside the sidebar on a wide window. On a narrower
// one, Both means the page's own theme, and CSS shows a switch between light and dark in place of the
// three buttons. Without JavaScript the control stays hidden and every panel shows.
import type { Theme } from './themes';

type Shown = Theme | 'both';

/** Two panels fit side by side. The same width as the media queries in kit.css. */
const FITS_BOTH = '(min-width: 70rem)';

/** The panels to draw for a choice, given the room there is and the page's theme. */
export function shownPanels(choice: Shown, fitsBoth: boolean, pageTheme: Theme): Shown {
  return choice !== 'both' || fitsBoth ? choice : pageTheme;
}

/** The theme the app is drawn in, read from its computed colors so that it agrees with the CSS. */
function drawnTheme(app: HTMLElement): Theme {
  const probe = document.createElement('span');
  // Or forced colors would replace the one that's read below.
  probe.style.forcedColorAdjust = 'none';
  probe.style.color = 'light-dark(rgb(255, 255, 255), rgb(0, 0, 0))';
  app.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color === 'rgb(0, 0, 0)' ? 'dark' : 'light';
}

/**
 * Wires the control up. `change` is given each update to run, so the caller can hold the reader's
 * place while the panels above it change height. `pageTheme` tells which theme the page is in.
 */
export function initSampleTheme(
  app: HTMLElement,
  change: (update: () => void) => void = (update) => update(),
  pageTheme: () => Theme = () => drawnTheme(app),
): void {
  const control = app.querySelector<HTMLElement>('[data-sg-samples]');
  const toggle = control?.querySelector<HTMLElement>('[data-sg-switch]');
  if (!control || !toggle) return;
  const wide = matchMedia(FITS_BOTH);
  let choice: Shown = 'both';

  const apply = () => {
    const shown = shownPanels(choice, wide.matches, pageTheme());
    if (shown === app.dataset.sgShow) return;
    change(() => {
      app.dataset.sgShow = shown;
      for (const button of control.querySelectorAll<HTMLElement>('[data-sg-choose]')) {
        button.setAttribute('aria-pressed', String(button.dataset.sgChoose === shown));
      }
      toggle.setAttribute('aria-checked', String(shown === 'dark'));
    });
  };

  control.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLElement>('[data-sg-choose]');
    if (!button) return;
    choice = button.dataset.sgChoose as Shown;
    apply();
  });
  toggle.addEventListener('click', () => {
    choice = app.dataset.sgShow === 'dark' ? 'light' : 'dark';
    apply();
  });
  wide.addEventListener('change', apply);
  // At that width CSS hides either the switch or the buttons. The one that had focus passes it on. Not
  // in the listener above, because Chrome can take focus away before it runs.
  control.addEventListener('focusout', (event) => {
    const hidden = event.target as HTMLElement;
    if (event.relatedTarget || hidden.checkVisibility()) return;
    apply();
    const next =
      hidden === toggle ? control.querySelector<HTMLElement>('[aria-pressed="true"]') : toggle;
    next?.focus();
  });
  // Any attribute, because each site sets its theme in its own way. The system's theme can also
  // change the page's without touching one.
  new MutationObserver(apply).observe(document.documentElement, { attributes: true });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', apply);
  apply();
  control.hidden = false;
}
