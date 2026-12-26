# Design rules: docs site (`docs-site/`)

Read this before a visual change to [mermaidlint.com](https://mermaidlint.com).
It says which piece to use and why. The values are in
[`src/styles/site.css`](src/styles/site.css), how each part is built is in
[AGENTS.md](AGENTS.md), and the logo and brand colours are in
[brand/README.md](../brand/README.md).

## Colour

| Role | Token | Use it for |
| --- | --- | --- |
| Accent | `--sl-color-text-accent` | Links in text, the selected tab or row, the main button's fill, and what is under the pointer |
| Ink | `--sl-color-white` | Headings, and a link's title where the accent would be too much |
| Text | `--sl-color-text` | Running text |
| Quiet | `--sl-color-gray-3` | Descriptions and captions; on a raised panel, `--ml-color-quiet-on-nav` |
| Hairline | `--sl-color-hairline` | Lines between sections, borders of cards and panes |
| Raised panel | `--sl-color-bg-nav` | Cards and the header |

- **The accent is mint on dark and rose on light.** Use the token, never the
  hex: each colour is readable on its own ground only. `--sl-color-white` is
  Starlight's name for the ink, and is near-black in the light theme.
- **The accent picks one thing out of its surroundings.** If most of a block
  would be accent, as in a list that is all links, set the links in ink and
  let the accent show on hover and focus.
- **Never set text in the accent if it is neither a link nor selected.** The
  wordmark's "lint" is the one exception.
- **The logo's pink, amber and teal are for shapes**, never for text.
- **The home page's footer has colours of its own**
  ([`footer.css`](src/styles/footer.css)), because it is dark in both themes.

## Links

| Kind | At rest | Pointer or keyboard focus | Where |
| --- | --- | --- | --- |
| In text | Accent, underlined | Starlight's | In a sentence, a card's text or a short list |
| Title | Ink, with no underline | Accent, underlined | A list of pages or posts, where every item is a link |
| Navigation | Grey; Playground alone is accent | Ink or accent, some with a tint | The header, sidebar and footers |
| Button | A pill | Per button | An action; one filled with the accent per group |

- **A link in a sentence is always underlined.** Colour alone does not mark it.
- **A title link needs another sign that it is a link**, such as an arrow or a
  card around it, since it has no underline at rest and a touch screen has no
  hover.

## Type

- **Fredoka (`--ml-font-display`) is for** the wordmark, each page's `h1`, the
  names in the footers' trees, and the home page's section headings, card
  titles, the lead post's title and label, tabs and buttons. Text, and headings
  inside a docs page, stay in Starlight's body font, which scans better.
- **Running text stops at 48rem** on the home page. Cards and the demo may
  fill the page's 67.5rem, in columns.

## Shape

- **Tabs are an underlined strip; pills are for actions.** Keep the two
  looking different.
- **Cards are for a few main destinations**, each with an icon, not for a
  long list.
- **Post cards are for a few blog posts** (`PostCards.astro`): the post's banner
  framed inside the card, then its title as a title link. One leads, wider and
  with its title in Fredoka; it alone has a label. In one column only the lead
  keeps its banner.

## Every change

- Whatever changes on hover also changes on keyboard focus, with a visible
  ring. New hover styles go in `@media (hover: hover)`, so a tap does not leave
  them lit.
- Motion stops under `prefers-reduced-motion`.
- Text is at least 4.5:1 against its ground, and icons that carry meaning 3:1.
  [`e2e/a11y.spec.ts`](e2e/a11y.spec.ts) checks text in both themes.
- Look at both themes, at 1280px and 375px wide.
