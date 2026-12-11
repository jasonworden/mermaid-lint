// Copied from jasonworden/astro-mermaid-starter@4dfc151 (src/scripts/mermaid/theme.ts); keep in step with it.
// Renders every `pre.mermaid` on the page and re-renders when the theme
// changes. This file holds no colours of its own, so it can be copied unchanged
// into another project: colours live in palette.ts, and
// theme-variables.ts maps them to Mermaid's theme variables.
import { DARK_PALETTE, LIGHT_PALETTE } from './palette';
import { type Mode, themeVariables } from './theme-variables';

const FONT_FAMILY =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export const LIGHT_VARS = themeVariables(LIGHT_PALETTE, 'light');
export const DARK_VARS = themeVariables(DARK_PALETTE, 'dark');

// Space in pixels above and below subgraph titles. Mermaid's
// default of 0 puts the title right on top of the first row of nodes; this
// is layout space, so it has to come from Mermaid rather than CSS.
export const SUBGRAPH_TITLE_MARGIN = { top: 4, bottom: 16 };

export function currentMode(): Mode {
  return document.documentElement.getAttribute('data-theme') === 'dark'
    ? 'dark'
    : 'light';
}

// Serialize renders: mermaid.run() mutates the diagram nodes, so two
// overlapping calls (e.g. fast theme toggles) corrupt each other's input and
// throw "Syntax error in text". Only one render runs at a time; a request
// that arrives mid-render is coalesced and applied afterwards.
let rendering = false;
let pendingMode: Mode | null = null;

async function renderMermaid(mode: Mode) {
  if (rendering) {
    pendingMode = mode;
    return;
  }
  rendering = true;
  const nodes = document.querySelectorAll<HTMLPreElement>('pre.mermaid');
  if (nodes.length) {
    // Restore each diagram's raw source before re-rendering so the toggle
    // can switch themes repeatedly without a page reload. Use textContent
    // (not innerHTML) so arrow syntax like `-->` is never HTML-parsed.
    nodes.forEach((el) => {
      el.removeAttribute('data-processed');
      el.textContent = el.getAttribute('data-diagram') || el.textContent || '';
    });
    try {
      // Loaded on demand so pages without diagrams never download the library.
      const { default: mermaid } = await import('mermaid');
      mermaid.initialize({
        startOnLoad: false,
        // Mermaid 12 made ELK and the `neo` look the defaults. Pin the
        // Mermaid 11 layout and look: the palette was tuned for them,
        // and ELK is a separate chunk the page would otherwise download.
        layout: 'dagre',
        look: 'classic',
        // Mermaid 12 also wraps flowchart labels at 120px (was 200px) and
        // widens every node to at least 120px, which makes our diagrams
        // much taller and narrower. Keep the Mermaid 11 sizing.
        flowchart: {
          wrappingWidth: 200,
          minNodeWidth: 0,
          subGraphTitleMargin: SUBGRAPH_TITLE_MARGIN,
        },
        theme: 'base',
        fontFamily: FONT_FAMILY,
        // Medium-weight labels: the regular weight reads thin at diagram sizes,
        // especially light on dark. Set here, in the CSS Mermaid scopes to each
        // SVG, because Mermaid measures labels before the SVG reaches the page;
        // a page stylesheet would apply after measuring and clip the labels.
        // Mermaid 12 parses this as a stylesheet, so it needs selectors; it
        // scopes them to the diagram. <b>/<strong> labels stay bold.
        themeCSS: 'text, tspan, span, p { font-weight: 500; }',
        themeVariables: mode === 'dark' ? DARK_VARS : LIGHT_VARS,
      });
      await mermaid.run({ querySelector: 'pre.mermaid' });
    } catch {
      // A failed load or render leaves the source in place; the next toggle retries.
    }
  }
  rendering = false;
  if (pendingMode !== null && pendingMode !== mode) {
    const next = pendingMode;
    pendingMode = null;
    void renderMermaid(next);
  } else {
    pendingMode = null;
  }
}

let requestedMode = currentMode();
void renderMermaid(requestedMode);

// Re-render whenever data-theme changes, whatever changed it: the toggle (via
// ThemeProvider's `theme-change` listener), an OS theme change, or a bfcache
// restore. Watching the attribute rather than the event means one render per
// change, and none when the attribute is set to the mode already shown.
new MutationObserver(() => {
  const mode = currentMode();
  if (mode === requestedMode) return;
  requestedMode = mode;
  void renderMermaid(mode);
}).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-theme'],
});
