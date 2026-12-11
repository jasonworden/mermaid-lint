// Copied from jasonworden/astro-mermaid-starter@4dfc151 (src/scripts/mermaid/interactions.ts); keep in step with it.
// The enlarged view of a diagram comes from the mermaid-lightbox library. The
// page's markup already has each diagram's figure and Enlarge button (see
// mermaid-meta.ts), so the library uses those and takes each diagram's name
// from its button. Its stylesheet is imported in global.css, because the
// button has to be hidden before any script runs.
//
// Like Mermaid itself, the library is loaded only on a page that has a diagram.
if (document.querySelector('pre.mermaid')) {
  void import('mermaid-lightbox').then(({ enhanceMermaid }) => {
    enhanceMermaid({
      selector: 'pre.mermaid',
      // The copy keeps the old theme's colours, so close it if the theme
      // changes. The page is inert while the dialog is open, so the toggle
      // can't be clicked; this is a safeguard for any other source of the event.
      closeOn: ['theme-change'],
    });
  });
}

// Makes this file a module, so the test can import it.
export {};
