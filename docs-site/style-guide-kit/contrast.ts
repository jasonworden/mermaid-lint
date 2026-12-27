// Fills in the style guide's contrast badges and hex values from the colors the browser has
// actually computed, so the page can't disagree with the CSS.
//
// Markup: <button data-contrast data-fg="--accent" data-bg="panel" data-min="4.5">, then its tip,
// <span class="sg-tip" role="tooltip" popover="manual">.
// data-fg / data-bg: a custom property name, or "panel" for the nearest
// .sg-theme block's background. data-min: the ratio the pair must reach.
// data-level: what the pair is used for, shown in the badge: "AA" (normal text, the
// default), "AA large" (text 24px and up), "Graphics" (logos and icons) or "Decorative"
// (no minimum, so it shows the ratio without a pass or fail). The tip
// gets a plain-words explanation and becomes the badge's description.
import { attachTip } from './tip';

type Rgb = [number, number, number];

// color(srgb …), which a computed color-mix(in srgb, …) comes out as, has channels from 0 to 1.
// Chrome may write a channel or an alpha in scientific notation, or as "none", which counts as 0.
const COLOR_VALUE = String.raw`([\d.]+(?:e-?\d+)?|none)`;
const SRGB_COLOR = new RegExp(
  String.raw`color\(srgb\s+${COLOR_VALUE}\s+${COLOR_VALUE}\s+${COLOR_VALUE}`,
);
const ALPHA = new RegExp(
  String.raw`(?:rgba?\(\s*[\d.]+[,\s]+[\d.]+[,\s]+[\d.]+\s*[,/]|color\(srgb[^/)]*\/)\s*${COLOR_VALUE}(%?)`,
);
const colorNumber = (text: string | undefined) => (text === 'none' ? 0 : Number(text));

/** Channels from 0 to 255, not always whole, of an rgb(), rgba(), color(srgb …) or hex color. */
export function parseRgb(value: string): Rgb | undefined {
  const srgb = value.match(SRGB_COLOR);
  if (srgb) return [1, 2, 3].map((i) => colorNumber(srgb[i]) * 255) as Rgb;
  const match = value.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  if (match) return [Number(match[1]), Number(match[2]), Number(match[3])];
  const hex = value.trim().match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1];
  if (!hex) return undefined;
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
}

/** The alpha, 0 to 1, of an rgb(), rgba() or color(srgb …) color; 1 when it has none. */
export function parseAlpha(value: string): number {
  const match = value.match(ALPHA);
  return match ? colorNumber(match[1]) / (match[2] ? 100 : 1) : 1;
}

function luminance([r, g, b]: Rgb): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 2 contrast ratio, 1 to 21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

// Paint CSS colors one over another on a 1px canvas and read the result, so
// any color syntax (oklch() included) and any transparency work: a
// see-through foreground is blended onto its background, as on the page.
// Without a canvas (unit tests), fall back to parsing the top color.
let canvasContext: CanvasRenderingContext2D | null | undefined;
function paint(layers: string[]): Rgb | undefined {
  canvasContext ??= document.createElement('canvas').getContext?.('2d', {
    willReadFrequently: true,
  });
  if (!canvasContext) return parseRgb(layers.at(-1) ?? '');
  canvasContext.clearRect(0, 0, 1, 1);
  for (const color of layers) {
    canvasContext.fillStyle = color;
    canvasContext.fillRect(0, 0, 1, 1);
  }
  const [r, g, b] = canvasContext.getImageData(0, 0, 1, 1).data;
  return [r ?? 0, g ?? 0, b ?? 0];
}

// A custom property's computed color, or the panel's background for "panel".
function colorOf(el: Element, source: string): string {
  const panel = el.closest('.sg-theme') ?? document.documentElement;
  if (source === 'panel') return getComputedStyle(panel).backgroundColor;
  const probe = document.createElement('span');
  probe.style.color = `var(${source})`;
  // Next to the badge, so that it reads a token set on the sample itself, not only on the panel.
  (el.parentElement ?? panel).append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

let tips = 0;

export function fillContrastBadges(root: ParentNode = document): void {
  for (const badge of root.querySelectorAll<HTMLElement>('[data-contrast]')) {
    const bgColor = colorOf(badge, badge.dataset.bg ?? 'panel');
    const fgColor = colorOf(badge, badge.dataset.fg ?? '');
    // The panel goes underneath, so a see-through background is measured as it looks on the page.
    const panelColor = colorOf(badge, 'panel');
    const bg = paint([panelColor, bgColor]);
    const fg = paint([panelColor, bgColor, fgColor]);
    if (!fg || !bg) continue;
    const ratio = contrastRatio(fg, bg);
    const min = Number(badge.dataset.min ?? 4.5);
    const hint = contrastHint(ratio, min, badge.dataset.level ?? 'AA');
    badge.textContent = hint.badge;
    badge.dataset.pass = String(hint.pass);
    const tip = badge.nextElementSibling;
    if (!(tip instanceof HTMLElement) || !tip.matches('.sg-tip')) continue;
    tip.replaceChildren(...hintNodes(hint));
    tip.id = `sg-tip-${++tips}`;
    badge.setAttribute('aria-describedby', tip.id);
    attachTip(badge, tip);
  }
}

/** A tip's content: a level chip and title, then the sentence with its ratio picked out. The
 * hidden ": " and "." make the description read as sentences to a screen reader. */
function hintNodes(hint: ContrastHint): Node[] {
  const el = (tag: string, className: string, text: string) => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  };
  const head = el('span', 'sg-tip-head', '');
  head.append(
    el('span', `sg-tip-chip${hint.pass ? '' : ' sg-tip-chip--fail'}`, hint.label),
    el('span', 'sg-sr', ': '),
    el('strong', 'sg-tip-title', hint.title),
    el('span', 'sg-sr', '. '),
  );
  const body = el('span', 'sg-tip-body', '');
  // The measured ratio comes first; the sentence may name the same figure again as the minimum.
  const at = hint.body.indexOf(hint.ratio);
  body.append(
    hint.body.slice(0, at),
    el('code', 'sg-tip-ratio', hint.ratio),
    hint.body.slice(at + hint.ratio.length),
  );
  // The hidden space keeps the sentence and the note apart when read as one description.
  return [head, body, el('span', 'sg-sr', ' '), el('span', 'sg-tip-note', hint.note)];
}

export interface ContrastHint {
  pass: boolean;
  /** What the badge shows, like "AA 5.1:1". */
  badge: string;
  /** The tip's chip ("AA", "Fails"), title and sentence, for someone new to WCAG. */
  label: string;
  title: string;
  body: string;
  /** A small line under the sentence saying what AA is. */
  note: string;
  /** The ratio as written in body, like "5.1:1". */
  ratio: string;
}

/** Plain-words explanation of a contrast ratio against the minimum its use needs. */
export function contrastHint(ratio: number, min: number, level: string): ContrastHint {
  const pass = ratio >= min;
  // One decimal, unless that rounds a failing ratio up to the minimum, as 4.47 would to 4.5.
  const digits = !pass && Number(ratio.toFixed(1)) >= min ? 2 : 1;
  const r = `${ratio.toFixed(digits)}:1`;
  const graphic = level === 'Graphics';
  const AA =
    "AA is WCAG's standard pass mark, the level most sites and accessibility laws require.";
  const AA_GRAPHICS = "AA is WCAG's standard pass mark. Logos and icons only need 3:1 to pass it.";
  const hint = (
    badge: string,
    label: string,
    title: string,
    body: string,
    note: string,
  ): ContrastHint => ({ pass, badge, label, title, body, note, ratio: r });
  if (level === 'Decorative') {
    return {
      ...hint(
        `Decorative ${r}`,
        'Decorative',
        'Not for text',
        `Measured ${r}. Decoration has no minimum, because nothing is lost if you can't see it.`,
        "Text needs 4.5:1 to pass AA, WCAG's standard pass mark. Logos and icons need 3:1.",
      ),
      pass: true,
    };
  }
  if (!pass) {
    return graphic
      ? hint(
          r,
          'Fails',
          'Too faint for a graphic',
          `Measured ${r}, below the 3:1 logos and icons need. Some people won't make it out.`,
          AA_GRAPHICS,
        )
      : hint(
          r,
          'Fails',
          'Too faint for text',
          `Measured ${r}, below the 4.5:1 text needs (3:1 if it's big). Readers with low vision or screen glare will struggle, so keep it for decoration.`,
          AA,
        );
  }
  if (graphic) {
    return hint(
      `Graphics ${r}`,
      'Graphics',
      'Passes for logos and icons',
      `Measured ${r}, above the 3:1 logos and icons need.`,
      AA_GRAPHICS,
    );
  }
  if (level === 'AA large') {
    return hint(
      `AA large ${r}`,
      'AA large',
      'Big text only',
      `Measured ${r}: enough for text 24px and up, which needs 3:1, but not for body text, which needs 4.5:1.`,
      "AA is WCAG's standard pass mark. Big text gets a lower bar because it's easier to read.",
    );
  }
  return hint(
    `AA ${r}`,
    'AA',
    'Readable at any size',
    `Measured ${r}, above the 4.5:1 normal text needs, so it's safe for body copy and small labels.`,
    AA,
  );
}

/** rgb (plus alpha, 0–255) to #rrggbb, or #rrggbbaa when see-through. */
export function toHex([r, g, b]: Rgb, alpha = 255): string {
  const parts = alpha < 255 ? [r, g, b, alpha] : [r, g, b];
  return `#${parts.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;
}

// Show each token's computed value as hex next to its name, and copy it on click.
function fillHexValues(root: ParentNode = document): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-hex]')) {
    const color = colorOf(button, button.dataset.hex ?? '');
    canvasContext ??= document.createElement('canvas').getContext?.('2d', {
      willReadFrequently: true,
    });
    if (!canvasContext) continue;
    // Read the forms parseRgb knows exactly; a canvas rounds see-through colors.
    const direct = parseRgb(color);
    let hex: string;
    if (direct) {
      hex = toHex(direct, parseAlpha(color) * 255);
    } else {
      canvasContext.clearRect(0, 0, 1, 1);
      canvasContext.fillStyle = color;
      canvasContext.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0, a = 255] = canvasContext.getImageData(0, 0, 1, 1).data;
      hex = toHex([r, g, b], a);
    }
    button.textContent = hex;
    button.title = `Copy ${hex}`;
    button.setAttribute('aria-label', `Copy ${hex}`);
    button.hidden = false;
    // Say "copied" only when the copy worked; without the Clipboard API (a page
    // not served over HTTPS) or when the browser refuses, say so instead. The
    // button's own text changes, and aria-live makes screen readers say it too.
    button.setAttribute('aria-live', 'polite');
    let reset: ReturnType<typeof setTimeout> | undefined;
    button.addEventListener('click', async () => {
      const copied = await Promise.resolve()
        .then(() => navigator.clipboard.writeText(hex))
        .then(
          () => true,
          () => false,
        );
      button.textContent = copied ? 'copied' : 'copy failed';
      button.dataset.copied = '';
      clearTimeout(reset);
      reset = setTimeout(() => {
        button.textContent = hex;
        delete button.dataset.copied;
      }, 1200);
    });
  }
}

function init(): void {
  fillContrastBadges();
  fillHexValues();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}
