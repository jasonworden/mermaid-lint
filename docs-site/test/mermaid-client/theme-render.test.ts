// Copied from jasonworden/astro-mermaid-starter@4dfc151 (src/scripts/mermaid/theme-render.test.ts); keep in step with it.
// @vitest-environment happy-dom
import {
  type MockInstance,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    run: vi.fn().mockResolvedValue(undefined),
  },
}));

// Separate from theme.test.ts: importing the module starts watching the
// theme, so each test here loads its own copy and stops it afterwards.
describe('diagram rendering', () => {
  let addListener: MockInstance<typeof document.addEventListener>;
  let observers: MutationObserver[];

  beforeEach(() => {
    vi.resetModules();
    addListener = vi.spyOn(document, 'addEventListener');
    observers = [];
    vi.stubGlobal(
      'MutationObserver',
      class extends MutationObserver {
        constructor(callback: MutationCallback) {
          super(callback);
          observers.push(this);
        }
      },
    );
  });

  afterEach(() => {
    for (const [type, listener] of addListener.mock.calls) {
      document.removeEventListener(type, listener as EventListener);
    }
    addListener.mockRestore();
    for (const observer of observers) observer.disconnect();
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute('data-theme');
    document.body.replaceChildren();
    vi.clearAllMocks();
  });

  async function loadMermaid() {
    const { default: mermaid } = await import('mermaid');
    return vi.mocked(mermaid);
  }

  it('does not initialize mermaid on a page without diagrams', async () => {
    await import('../../src/mermaid/client/theme');
    await new Promise((resolve) => setTimeout(resolve));
    expect((await loadMermaid()).initialize).not.toHaveBeenCalled();
  });

  it('renders diagrams and re-renders them when data-theme changes', async () => {
    document.body.innerHTML =
      '<pre class="mermaid" data-diagram="graph TD">graph TD</pre>';
    const { DARK_VARS, LIGHT_VARS } = await import(
      '../../src/mermaid/client/theme'
    );
    const mermaid = await loadMermaid();
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(1));
    expect(mermaid.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({ themeVariables: LIGHT_VARS }),
    );

    // As ThemeProvider does for an OS theme change or a bfcache restore: no event.
    document.documentElement.setAttribute('data-theme', 'dark');
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(2));
    expect(mermaid.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({ themeVariables: DARK_VARS }),
    );
  });

  it('renders once for a toggle, which fires theme-change and sets data-theme', async () => {
    document.body.innerHTML =
      '<pre class="mermaid" data-diagram="graph TD">graph TD</pre>';
    await import('../../src/mermaid/client/theme');
    const mermaid = await loadMermaid();
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(1));

    document.dispatchEvent(
      new CustomEvent('theme-change', { detail: { theme: 'dark' } }),
    );
    document.documentElement.setAttribute('data-theme', 'dark');
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mermaid.run).toHaveBeenCalledTimes(2);
  });

  it('does not re-render when data-theme is set to the mode already shown', async () => {
    document.body.innerHTML =
      '<pre class="mermaid" data-diagram="graph TD">graph TD</pre>';
    await import('../../src/mermaid/client/theme');
    const mermaid = await loadMermaid();
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(1));

    document.documentElement.setAttribute('data-theme', 'light');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mermaid.run).toHaveBeenCalledTimes(1);
  });

  it('leaves room below subgraph titles so they read as headers', async () => {
    document.body.innerHTML =
      '<pre class="mermaid" data-diagram="graph TD">graph TD</pre>';
    const { SUBGRAPH_TITLE_MARGIN } = await import(
      '../../src/mermaid/client/theme'
    );
    const mermaid = await loadMermaid();
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(1));
    expect(SUBGRAPH_TITLE_MARGIN.bottom).toBeGreaterThan(0);
    expect(mermaid.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({
        flowchart: expect.objectContaining({
          subGraphTitleMargin: SUBGRAPH_TITLE_MARGIN,
        }),
      }),
    );
  });

  it('pins the Mermaid 11 layout, look and label sizing', async () => {
    document.body.innerHTML =
      '<pre class="mermaid" data-diagram="graph TD">graph TD</pre>';
    await import('../../src/mermaid/client/theme');
    const mermaid = await loadMermaid();
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(1));
    expect(mermaid.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({
        layout: 'dagre',
        look: 'classic',
        theme: 'base',
        flowchart: expect.objectContaining({
          wrappingWidth: 200,
          minNodeWidth: 0,
        }),
      }),
    );
  });

  it("sets label weight inside Mermaid's own CSS, so labels are measured at it", async () => {
    document.body.innerHTML =
      '<pre class="mermaid" data-diagram="graph TD">graph TD</pre>';
    await import('../../src/mermaid/client/theme');
    const mermaid = await loadMermaid();
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(1));
    expect(mermaid.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({
        themeCSS: expect.stringContaining('font-weight: 500'),
      }),
    );
  });
});
