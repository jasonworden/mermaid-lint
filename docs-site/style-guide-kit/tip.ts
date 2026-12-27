// The tip that explains a contrast badge. It's the badge's description, so a screen reader says it
// after the badge's own text.
//
// It opens on mouse hover (after a short delay) and on keyboard focus. A click or tap pins it
// open, which is how touch screens get it, and a second one closes it. Escape, a click
// elsewhere, or moving the pointer away (unless it's pinned) closes it. The pointer can move
// from the badge onto the tip without it closing, as WCAG 1.4.13 asks. One tip is open at a time.
//
// CSS anchor positioning places the tip (.sg-tip in kit.css).

const SHOW_DELAY_MS = 300;
const HIDE_DELAY_MS = 150;

interface Tip {
  trigger: HTMLElement;
  tip: HTMLElement;
  hide: () => void;
}

let current: Tip | undefined;
let count = 0;
let documentWired = false;

function wireDocument(): void {
  if (documentWired) return;
  documentWired = true;
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') current?.hide();
  });
  document.addEventListener('pointerdown', (event) => {
    const target = event.target as Node | null;
    if (current && target && !current.trigger.contains(target) && !current.tip.contains(target)) {
      current.hide();
    }
  });
}

/** Opens a tip, which is a manual popover, for its trigger on hover, keyboard focus and click. */
export function attachTip(trigger: HTMLElement, tip: HTMLElement): void {
  wireDocument();
  const name = `--sg-tip-${++count}`;
  trigger.style.setProperty('anchor-name', name);
  tip.style.setProperty('position-anchor', name);

  let pinned = false;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  const isOpen = () => tip.matches(':popover-open');

  const entry: Tip = { trigger, tip, hide };

  function show(): void {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    if (isOpen()) return;
    current?.hide();
    tip.showPopover();
    current = entry;
  }

  function hide(): void {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    pinned = false;
    if (current !== entry) return;
    if (isOpen()) tip.hidePopover();
    current = undefined;
  }

  // Leaving by mouse closes the tip after a moment, so the pointer can cross onto it.
  function hideSoon(): void {
    clearTimeout(showTimer);
    if (pinned || trigger.matches(':focus-visible')) return;
    hideTimer = setTimeout(hide, HIDE_DELAY_MS);
  }

  const byMouse = (event: PointerEvent) => event.pointerType === 'mouse';

  trigger.addEventListener('pointerenter', (event) => {
    if (!byMouse(event)) return;
    clearTimeout(hideTimer);
    showTimer = setTimeout(show, SHOW_DELAY_MS);
  });
  tip.addEventListener('pointerenter', () => clearTimeout(hideTimer));
  for (const part of [trigger, tip]) {
    part.addEventListener('pointerleave', (event) => byMouse(event) && hideSoon());
  }

  // A mouse click's focus leaves opening to the click.
  trigger.addEventListener('focus', () => trigger.matches(':focus-visible') && show());
  trigger.addEventListener('blur', hide);
  trigger.addEventListener('click', () => {
    if (pinned) {
      hide();
    } else {
      pinned = true;
      show();
    }
  });
}
