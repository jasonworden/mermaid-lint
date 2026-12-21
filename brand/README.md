# mermaid-lint brand

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="lockup-on-dark.svg">
  <img src="lockup-on-light.svg" alt="mermaid-lint" width="360">
</picture>

The mark, the name and the colours, for anyone writing about mermaid-lint,
linking to it or building on it. Everything here is MIT, like the code.

## The mark

A duster whose two swept heads make a mermaid tail.
[`packages/core/assets/favicon.svg`](../packages/core/assets/favicon.svg) is
the one drawing of it: the docs site's header and favicon, the READMEs, and
every file in this folder use it as it is. It has no background, so it works
on light and dark grounds.

- Leave a quarter of its width clear on every side.
- Don't show it smaller than 16px. It has no simpler version for small sizes.
- Don't recolour it, outline it, rotate it, or put it on a busy picture.

[`mark-512.png`](mark-512.png) is the mark at 512px with a transparent
ground, for a profile picture or anywhere an SVG won't do. The VS Code
extension's icon (`packages/vscode/media/icon.png`) is drawn from the same
mark.

## The name

Write it **mermaid-lint**: lower case, with the hyphen, in running text too.
The packages are `@mermaid-lint/*` and the site is
[mermaidlint.com](https://mermaidlint.com).

As a wordmark it is set in [Fredoka](https://fonts.google.com/specimen/Fredoka)
SemiBold, as the docs site's header sets it:

- "mermaid" in the ground's ink colour;
- the hyphen drawn as a short rounded bar in amber;
- "lint" in the accent: mint on dark grounds, rose on light ones.

| File | Use it on |
| --- | --- |
| [`lockup-on-dark.svg`](lockup-on-dark.svg) | dark grounds: the mark beside the name |
| [`lockup-on-light.svg`](lockup-on-light.svg) | light grounds |
| [`wordmark-on-dark.svg`](wordmark-on-dark.svg) | dark grounds, the name alone |
| [`wordmark-on-light.svg`](wordmark-on-light.svg) | light grounds |

The text in every file is outlined, so they need no font installed. Their
grounds are transparent: the colours, not a background, are what make each
one right for its ground.

## Colours

The mark's own colours are for shapes. None of them is meant for body text.

| Colour | Hex | In the mark |
| --- | --- | --- |
| Pink | `#e23d78` | the heads |
| Deep pink | `#a81f55` | the bristles |
| Amber | `#f08c00` | the cup, and the hyphen in the name |
| Teal | `#0e9f8e` | the handle |

Around the mark:

| Role | On dark | On light |
| --- | --- | --- |
| Ground | `#14161f` | `#ffffff` |
| Ink ("mermaid", headings) | `#e8e9ee` | `#1f2430` |
| Accent ("lint", links) | `#8fd9bc` | `#b3405f` |
| Muted text | `#a3a8b5` | `#5b6270` |

The accents are the docs site's (`docs-site/src/styles/site.css`). The greys
are the [merfolk-js](https://github.com/merfolk-js/brand) family's, which the
share card has always used.

## Share card

[`docs-site/public/og-card.png`](../docs-site/public/og-card.png) is the
1200x630 card that link previews show for mermaidlint.com: the mark, the name,
the tagline and the address.

## Rebuilding

```bash
pnpm brand
```

`scripts/brand.mjs` writes every file above from `favicon.svg`, and
`scripts/brand.test.mjs` (part of `pnpm test`) fails when a committed file is
not what it writes, or when its colours drift from the mark or the site.

## Elsewhere

merfolk-js's [brand repo](https://github.com/merfolk-js/brand) draws this mark
beside its own on the joint Ko-fi cover. It keeps a copy of `favicon.svg` and
checks against this repo weekly, so a change to the mark here reaches it.
