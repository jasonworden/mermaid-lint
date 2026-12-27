# astro-style-guide-kit

Components that draw a style guide page for an Astro site. You write the page, with your site's real
components in it. The kit draws everything around them:

- a sidebar, made from the page, that marks the section being read;
- each sample twice, in your light theme and your dark theme;
- a control to show the light samples, the dark ones or both;
- a search, opened with ⌘K or Ctrl+K, that finds a section by its name or by what's in it;
- contrast ratios, measured in the browser from your colors, and color values to copy.

It needs Astro 7, and nothing else. There's no integration to add and no settings file.

**It isn't published yet.** `astro-style-guide-kit` is
[a working name that will change before it's published](https://github.com/jasonworden/jasonworden.github.io/issues/293).
For now, only a package in the same pnpm workspace can use it:

```json
{
  "dependencies": {
    "astro": "^7.0.0",
    "astro-style-guide-kit": "workspace:*"
  }
}
```

[`example/`](example) is a small site that uses all of it.

## A complete page

Save this as `src/pages/style-guide.astro`, and open `/style-guide/`.

```astro
---
import {
  ContrastBadge,
  Group,
  HexValue,
  Story,
  StyleGuide,
  type Theme,
} from "astro-style-guide-kit";
---

<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width" />
    <title>Style guide</title>
  </head>
  <body>
    <StyleGuide title="Style guide" subtitle="example.com">
      <a slot="links" href="/">Home</a>
      <Fragment slot="intro">
        <h1>Style guide</h1>
        <p>Every part of the site, in both themes.</p>
      </Fragment>

      <Group title="Foundations">
        <Story title="Link color">
          <p slot="note">For anything you can click.</p>
          <ContrastBadge fg="--link" />
          <HexValue token="--link" />
        </Story>
      </Group>

      <Group title="Components">
        <Story title="Button">
          <button class="button" type="button">Order</button>
        </Story>
        <Story title="Text field">
          {
            (theme: Theme) => (
              <>
                <label for={`name-${theme}`}>Name</label>
                <input id={`name-${theme}`} />
              </>
            )
          }
        </Story>
      </Group>

      <Group title="Guidelines">
        <Story title="Writing" plain>
          <p>Use short sentences.</p>
        </Story>
      </Group>
    </StyleGuide>
  </body>
</html>

<style is:global>
  [data-theme="light"] {
    --link: #0a55c4;
  }

  [data-theme="dark"] {
    --link: #86b4ff;
  }

  body {
    font-family: system-ui, sans-serif;
  }

  .button {
    border: 2px solid var(--link);
    background: none;
    color: var(--link);
  }
</style>
```

On a real site, import your stylesheet instead of writing the `<style>` block.

### Samples

A sample is what you put inside a `Story`. Write it once, and it's drawn in both themes.

Most samples are plain markup or components. When a sample needs to know its theme, write a function.
In the page above, "Text field" uses one so that its two copies don't share an id.

Add `widths` for a sample that changes shape with its width, such as a table that stacks. Desktop and
Mobile buttons above it draw it at either width. It starts on Mobile.

- The sample has to use container queries. The buttons change the room it has, not the window.
- Where a desktop's width doesn't fit, the sample scrolls sideways in its panel.
- Without JavaScript the buttons are hidden, and the sample is a phone's width.

Add `plain` for text that has no themes to compare, such as writing rules. It's drawn once, with no
panels.

## Components

### `StyleGuide`

The whole app. It fills the window, so give it a page of its own, with one `StyleGuide` in it.

| Prop       | Type     | What it does                                                                                              |
| ---------- | -------- | --------------------------------------------------------------------------------------------------------- |
| `title`    | `string` | The name at the top of the sidebar.                                                                       |
| `subtitle` | `string` | Optional. A small line under the title, such as your site's address.                                      |
| `logoHref` | `string` | Optional. Where the logo links, such as `/`. Without it, the logo is part of the title's link to the top. |
| `themes`   | `Themes` | Optional. How your site turns each theme on. See [Themes](#themes).                                       |

| Slot      | What goes in it                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------------ |
| (default) | The groups.                                                                                            |
| `logo`    | Your logo, beside the title. Make it about `2rem` tall.                                                |
| `actions` | Controls beside the title, such as your theme toggle. See [The Samples control](#the-samples-control). |
| `links`   | Links at the bottom of the sidebar, such as one back to your site.                                     |
| `intro`   | The top of the page. Include an `<h1>`. The sidebar lists it first, as "Introduction".                 |
| `footer`  | The end of the content, under the last story, such as a copyright line.                                |

All the named slots are optional. With no `intro`, the kit adds an `<h1>` with the title for screen
readers.

#### The Samples control

The toolbar has a control named "Samples". It picks which themes the samples show, and leaves the rest of
the page alone.

- In a window at least `70rem` wide it's three buttons: Light, Dark and Both. It starts on Both.
- In a narrower one there's no room for both, so it's a switch between light and dark. A press anywhere
  on it changes the theme. It starts on the page's own theme.

On a phone the word "Samples" is only read out, so that the section's name has room. With large text
there, whatever you put in `actions` goes under the title when it doesn't fit beside it.

It needs JavaScript. Without it, the control stays hidden and every sample shows in both themes.

If you put your own theme toggle in `actions`, the page has two. Put a word such as "Page" beside yours,
to say what it changes.

#### The search

⌘K or Ctrl+K opens it, and so does its button: at the top of the sidebar, or in the toolbar where the
sidebar is a drawer. On a phone with large text the button is in the drawer only.

- It lists every section, then narrows the list as you type. Every word you type has to match.
- It looks in titles, groups, notes and samples, so it finds a token by its name or its color value.
  Matching titles come first.
- It reads only the samples that show. With the light ones picked, it won't find a dark theme's color.
- It leaves ⌘K alone while another dialog is open.
- Esc, a click outside or its button closes it. The button shows `Esc` where there's a mouse and room, and
  an X otherwise.

There's nothing to set up, and no index to build. It needs JavaScript. Without it, its buttons stay
hidden.

### `Group`

A set of stories under one banner. Its only prop is `title`, which is also its name in the sidebar,
where it links to the first story. Every story goes in a group.

### `Story`

One section of the page.

| Prop     | Type      | What it does                                                                         |
| -------- | --------- | ------------------------------------------------------------------------------------ |
| `title`  | `string`  | The section's heading, and its entry in the sidebar.                                 |
| `id`     | `string`  | Optional. The section's address. "Text field" gets `text-field` if you leave it out. |
| `plain`  | `boolean` | Optional. Draws the content once, with no theme panels.                              |
| `widths` | `boolean` | Optional. Adds Desktop and Mobile buttons. See [Samples](#samples).                  |

The default slot is the sample. The `note` slot is for text between the heading and the sample.

### `ContrastBadge`

The contrast ratio of two colors, and whether it passes. Hover, focus or tap it for an explanation.

| Prop    | Type     | What it does                                                                                                            |
| ------- | -------- | ----------------------------------------------------------------------------------------------------------------------- |
| `fg`    | `string` | The custom property that holds the text color, such as `--link`.                                                        |
| `bg`    | `string` | Optional. The custom property that holds the background. It's the panel's own if you leave it out.                      |
| `min`   | `number` | Optional. The ratio the pair needs. It's 4.5 if you leave it out.                                                       |
| `level` | `string` | Optional. What the pair is for: `AA` (any text), `AA large`, `Graphics` or `Decorative`. It's `AA` if you leave it out. |

The ratio needs JavaScript. Without it, a badge shows only "–".

`level` only changes the words. For large text or graphics, set `min={3}` too. The exception is
`Decorative`, which has no minimum: the badge shows the ratio with no pass or fail.

### `HexValue`

A color's value as hex. Click it to copy. Its only prop is `token`, the custom property that holds the
color. It needs JavaScript, and stays hidden without it.

## Themes

The kit has to turn on one theme for part of a page. So it needs to know which attributes do that on
your site. It puts them on each panel.

By default they are `data-theme="light"` and `data-theme="dark"`. If your site uses classes, say so:

```astro
<StyleGuide title="Style guide" themes={{ light: { class: "light" }, dark: { class: "dark" } }} />
```

Give both themes a selector that works on any element:

```css
/* The light panel stays light on a dark page. */
:root,
[data-theme="light"] {
  --link: #0a55c4;
}

[data-theme="dark"] {
  --link: #86b4ff;
}
```

With `:root` alone for the light theme, a dark page would make both panels dark.

Colors written with `light-dark()` also work. The kit sets `color-scheme` on each panel.

The sidebar and the toolbar follow the same attributes on `<html>`. If it has neither theme's, they
follow the page's `color-scheme`, which is light unless you set it.

## Colors and fonts

The kit has its own colors and fonts, for both themes. To use yours, set these on `.sg-theme`:

```css
.sg-theme {
  --sg-accent: var(--link);
  --sg-font: Georgia, serif;
}
```

That class is on the app and on every panel, so each one uses its own theme's values. Set them outside
any `@layer`. The defaults win over a rule in a layer.

| Token               | What it's for                                                                          |
| ------------------- | -------------------------------------------------------------------------------------- |
| `--sg-page`         | The background of the page and the panels.                                             |
| `--sg-text`         | Text. Lines and tints are made from it too.                                            |
| `--sg-muted`        | Quieter text, such as the subtitle.                                                    |
| `--sg-heading`      | Headings.                                                                              |
| `--sg-accent`       | What you click, and focus rings.                                                       |
| `--sg-on-accent`    | Text on the accent color.                                                              |
| `--sg-mark`         | The section being read, its group, the banners, passing badges and found words.        |
| `--sg-fail`         | Failing badges.                                                                        |
| `--sg-font`         | The kit's own text.                                                                    |
| `--sg-font-heading` | Headings, the groups in the sidebar and the toolbar's buttons. `--sg-font` by default. |
| `--sg-font-code`    | Badges, hex values and panel labels.                                                   |
| `--sg-band`         | The background of a group's banner. It can be a gradient.                              |
| `--sg-band-text`    | The title on it.                                                                       |
| `--sg-band-edge`    | The line under it, as a gradient.                                                      |

The default colors pass WCAG AA. Check your own, because the kit doesn't.

## Your CSS and the kit's

Styles for bare elements, such as `button`, `nav a:hover` or `*`, don't change the kit's own parts.
Your samples, and whatever you put in a slot, keep them. Text in both takes its font from your
`<body>`, but not its color. The background and the text color behind them are the kit's, in panels,
slots and `plain` stories. A color that you set on an element itself still applies.

The app fills the window. So on this page the kit resets the size, spacing, border, position and layout
of `<html>` and `<body>`, and hides their `::before` and `::after`.

Class names that start with `sg-` are the kit's. Use them only to reach what you put inside, such as
`.sg-links a`.

## Known limits

### Theme limits

- A site that only uses `prefers-color-scheme` shows the same theme in both panels.
- With Tailwind's `dark` class on `<html>`, `dark:` styles also apply inside the light panel.

### Sample limits

- A function has to be the whole sample. Put any markup around it inside the function.
- A function in a `plain` story isn't given a theme.
- Samples share the page with the kit. One with `position: fixed` isn't kept inside its panel.

### Title and id limits

- Two groups can't share a title. Two stories can, if you give one of them an `id`.
- Titles clash when they make the same id. "A & B" and "A B" both make `a-b`.
- Two stories can't share an id. `main` and `introduction` are taken by the kit.
- A title needs a letter or a number to make an id from. A story can set its `id` instead.

The build stops with an error that names the title when one of these goes wrong.

### CSS limits

- Selectors with an id, and `!important`, still reach the kit's parts.
- Your `::first-line` styles still reach the kit's titles and labels. So do `::first-letter` styles on
  anything but `p` and `h2`.
- The kit's text also keeps a few styles that it takes from `<body>`, such as `direction`,
  `writing-mode`, `visibility`, `user-select` and font smoothing.
- The kit is sized in `rem`. If your site changes the root font size, the kit scales with it.

### Not tested yet

- React, Vue and Svelte components in a sample.
- Astro's `<ClientRouter />`.
