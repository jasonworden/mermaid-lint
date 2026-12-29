# Design rules: docs site (`docs-site/`)

Read this before a visual change to [mermaidlint.com](https://mermaidlint.com).
It says which piece to use and why. The
[style guide](https://mermaidlint.com/style-guide/) shows each one in both
themes; change it with this file. The values are in
[`src/styles/site.css`](src/styles/site.css), how each part is built is in
[AGENTS.md](AGENTS.md), and the logo and brand colors are in
[brand/README.md](../brand/README.md).

## Color

| Role | Token | Use it for |
| --- | --- | --- |
| Link | `--ml-color-link` | What a link takes under the pointer or keyboard focus, and focus rings on links |
| Accent | `--sl-color-text-accent` | The selected tab or row, the main button's fill, and the header's Playground |
| Ink | `--sl-color-white` | Headings, and a link's title where the accent would be too much |
| Text | `--sl-color-text` | Running text |
| Quiet | `--sl-color-gray-3` | Descriptions and captions; on a raised panel, `--ml-color-quiet-on-nav` |
| Hairline | `--sl-color-hairline` | Lines between sections, borders of cards and panes |
| Control | `--ml-color-control` | The edge of a field, a switch or an outlined button |
| Raised panel | `--sl-color-bg-nav` | Cards and the header |

- **Pink means "you can click this", in both themes.** Links are in ink or the
  text's color at rest, and pink shows under the pointer. A page of colored
  links has nothing that stands out, and mint is only 1.08:1 against the text
  around it, so it never marked a link by itself.
- **The accent is structure:** mint on dark and rose on light. It says what is
  selected and which button is the main one. In the light theme the link color
  and the accent are the same rose, so check a choice between the two in the
  dark theme.
- **Use the tokens, never the hex:** each color is readable on its own ground
  only. `--sl-color-white` is Starlight's name for the ink, and is near-black in
  the light theme.
- **Never set text in the accent if it is neither a button nor selected.** The
  wordmark's "lint" is the one exception.
- **The logo's colors are for shapes**, never for text: `--ml-logo-pink`,
  `--ml-logo-deep-pink`, `--ml-logo-amber` and `--ml-logo-teal`.
- **The home page's footer has colors of its own**
  ([`footer.css`](src/styles/footer.css)), because it is dark in both themes.

## Links

| Kind | At rest | Pointer or keyboard focus | Where |
| --- | --- | --- | --- |
| In text | The text's color, with a thin underline | The underline turns pink and thicker; the text does not change | In a sentence, a card's text or a short list |
| Title | Ink, with no underline | Pink, with no underline; a card's border turns pink too | A list of pages or posts, where every item is a link |
| Onward | The text's color, semibold, with a `→` | Pink | One link beside a section's heading, such as "All posts" |
| Navigation | Gray; Playground alone is accent | Ink or pink, some with a tint | The header, sidebar and footers, and the boxes under a page's title (Copy page, View Markdown) |
| Button | A pill | Per button | An action; one filled with the accent per group |
| Back to top | A round arrow in a pink ring | The ring fills with pink | The corner of a page with a sidebar, once its title is out of view |

- **A link in a sentence is always underlined.** Its color does not mark it.
- **Never underline a title in a card.** The card is the sign that it is a
  link, and a heading's worth of underline is louder than the title.
- **A title link needs another sign that it is a link**, such as an arrow or a
  card around it, since it has no underline at rest and a touch screen has no
  hover.
- **These are jasonworden.com's link rules**, so the two sites feel related. The
  pinks differ: each is tuned to its own ground.

## Type

- **Fredoka (`--ml-font-display`) is for** the wordmark, each page's `h1`, the
  names in the footers' trees, and the home page's section headings, card
  titles, the lead post's title and label, tabs and buttons. The style guide's
  own headings use it too. Text, and headings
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
- Text is at least 4.5:1 against its ground. Icons that carry meaning and the
  edges of controls are 3:1. [`e2e/a11y.spec.ts`](e2e/a11y.spec.ts) checks text
  at rest in both themes, and [`e2e/links.spec.ts`](e2e/links.spec.ts) checks
  what axe does not see: links under the pointer, control edges and the demo's
  line numbers.
- Whatever scrolls can be scrolled by keyboard. Wide tables are tab stops
  ([`src/scrollable-tables.ts`](src/scrollable-tables.ts)).
- Look at both themes, at 1280px and 375px wide.
