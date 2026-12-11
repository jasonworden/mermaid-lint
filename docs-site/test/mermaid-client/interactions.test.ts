// Copied from jasonworden/astro-mermaid-starter@4dfc151 (src/scripts/mermaid/interactions.test.ts); keep in step with it.
// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The markup the Mermaid Markdown plugin and MermaidDiagram component produce. */
const FIGURE = `
  <div class="mermaid-figure">
    <pre class="mermaid" data-processed="true"><svg id="mermaid-1" aria-roledescription="flowchart-v2" viewBox="0 0 100 50"></svg></pre>
    <button type="button" class="mermaid-enlarge" aria-haspopup="dialog" data-label="Gantt chart" aria-label="Enlarge Gantt chart"></button>
  </div>`;

const lightbox = () =>
  document.querySelector<HTMLDialogElement>('dialog.mermaid-lightbox');
const click = (el: Element) =>
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }));

async function load(html: string) {
  vi.resetModules();
  document.body.innerHTML = html;
  await import('../../src/mermaid/client/interactions');
}

describe('mermaid-interactions', () => {
  describe('on a page with a diagram', () => {
    beforeEach(async () => {
      await load(FIGURE);
      await vi.waitFor(() => expect(lightbox()).not.toBeNull());
    });

    it("uses the page's own figure and Enlarge button", () => {
      expect(document.querySelectorAll('.mermaid-figure')).toHaveLength(1);
      expect(document.querySelectorAll('.mermaid-enlarge')).toHaveLength(1);
      expect(
        document
          .querySelector('.mermaid-figure')!
          .hasAttribute('data-mermaid-lightbox-ready'),
      ).toBe(true);
    });

    it("names the dialog from the button's build-time label, not the SVG", () => {
      click(document.querySelector('.mermaid-enlarge')!);
      expect(lightbox()!.open).toBe(true);
      expect(lightbox()!.getAttribute('aria-label')).toBe(
        'Enlarged Gantt chart',
      );
      expect(lightbox()!.querySelector('svg')!.id).toBe('mermaid-1-lightbox');
    });

    it('opens when the diagram itself is clicked', () => {
      click(document.querySelector('pre.mermaid svg')!);
      expect(lightbox()!.open).toBe(true);
    });

    it('closes on theme-change, because the copy would keep the old colours', () => {
      click(document.querySelector('.mermaid-enlarge')!);
      document.dispatchEvent(new CustomEvent('theme-change'));
      expect(lightbox()!.open).toBe(false);
    });
  });

  it('adds nothing to a page without a diagram', async () => {
    await load('<p>No diagrams here.</p>');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(lightbox()).toBeNull();
  });
});
