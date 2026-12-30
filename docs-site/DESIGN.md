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
| Accent | `--sl-color-text-accent` | What is selected, the main button's fill, the header's Playground, a link under the pointer or keyboard focus, and focus rings on links |
| Ink | `--sl-color-white` | Headings, and a link's title at rest |
| Text | `--sl-color-text` | Running text |
| Quiet | `--sl-color-gray-3` | Descriptions and captions; on a raised panel, `--ml-color-quiet-on-nav` |
| Hairline | `--sl-color-hairline` | Lines between sections, borders of cards and panes |
| Control | `--ml-color-control` | The edge of a field, a switch or an outlined button |
| Raised panel | `--sl-color-bg-nav` | Cards and the header |

- **One accent, green in both themes.** It marks what is selected, the main
  action, and the link you are on.
- **Everything else is neutral**, links at rest included: a page of colored
  links has nothing that stands out. Red, orange and green text in results means
  an error, a warning and a pass. Pink is only for the logo and illustrations:
  as an accent it was too close to the red of an error.
- **On dark, the accent alone is a weak sign on text:** it is 1.08:1 against the
  text's color and 1.64:1 against the ink. A link that changes color under the
  pointer changes something else too, such as an underline, a tint or a border.
- **Use the tokens, never the hex:** each color is readable on its own ground
  only. `--sl-color-white` is Starlight's name for the ink, and is near-black in
  the light theme.
- **Never set other text in the accent.** The wordmark's "lint" has a color of
  its own, the [brand's](../brand/README.md): mint on dark and rose on light.
- **The logo's colors are for shapes**, never for text: `--ml-logo-pink`,
  `--ml-logo-deep-pink`, `--ml-logo-amber` and `--ml-logo-teal`.
- **The home page's footer has colors of its own**
  ([`footer.css`](src/styles/footer.css)), because it is dark in both themes.

## Links

| Kind | At rest | Pointer or keyboard focus | Where |
| --- | --- | --- | --- |
| In text | The text's color, with a thin underline | The underline turns green and thicker; the text does not change | In a sentence, a card's text or a short list |
| Title | Ink, with no underline | Green, with an underline; in a card, no underline, and the card's border turns green | A list of pages or posts, where every item is a link |
| Onward | The text's color, semibold, with a `→` | Green, with an underline | One link beside a section's heading, such as "All posts" |
| Navigation | Gray; Playground alone is accent | Ink or green, some with a tint | The header, sidebar and footers, and the boxes under a page's title (Copy page, View Markdown) |
| Button | A pill | Per button | An action; one filled with the accent per group |
| Back to top | A round arrow in a gray ring | The ring fills with green | The corner of a page with a sidebar, once its title is out of view |

- **A link in a sentence is always underlined.** Its color does not mark it.
- **Never underline a title in a card.** The card is the sign that it is a
  link, and a heading's worth of underline is louder than the title.
- **A title link needs another sign that it is a link**, such as an arrow or a
  card around it, since it has no underline at rest and a touch screen has no
  hover.
- **These started as jasonworden.com's link rules**, whose accent is pink.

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
