# Design notes: Customer 360 and Next Best Action

The app and the landing page share one look. Keep these choices when you change either.

## Idea

A relationship banker's desk: warm oat paper, deep spruce ink, and one apricot accent reserved for
the *next best action*. Everything else stays calm so the recommended offer is the thing your eye lands on.

## Logo mark

Two concentric rings (the 360 view) with a short apricot arrow leaving the outer ring (the next action).
Text wordmark: "Customer 360" with "Next Best Action" as a small caption. No Snowflake logo files.

```svg
<svg viewBox="0 0 32 32"><rect width="32" height="32" rx="16" fill="#0F4C45"/>
<circle cx="16" cy="16" r="9" fill="none" stroke="#F6F3EC" stroke-width="2"/>
<circle cx="16" cy="16" r="4" fill="#F6F3EC"/>
<path d="M22 10l5-5M22.5 5H27v4.5" fill="none" stroke="#F59E6C" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
```

## Palette

| Token | Light | Dark | Use |
|---|---|---|---|
| `oat` | `#F6F3EC` | `#0E1614` | Page background |
| `card` | `#FFFFFF` | `#15201D` | Cards, tables, drawer |
| `well` | `#EEE9DD` | `#1C2925` | Table headers, insets, skeletons |
| `line` | `#DDD5C4` | `#2A3A35` | Hairlines, chart grid |
| `ink` | `#15231F` | `#E8EEEA` | Text |
| `muted` | `#55625D` | `#9DB0A8` | Secondary text (AA on `oat` and `card`) |
| `spruce` | `#0F4C45` | `#5FC2A9` | Brand, primary buttons, selected tab, main series |
| `apricot` | `#A54A1B` text / `#F59E6C` fill | `#F59E6C` | Next best action only: offer chips, NBA value, the logo arrow |
| `risk` | `#A3242F` | `#F2808A` | Churn risk high, falling balances |
| `sky` | `#2F6690` | `#8EC1E8` | Secondary chart series (digital, propensity) |

Apricot text uses the darker `#A54A1B` so it passes AA on white and on its own `apricot-soft` chip (4.8:1); the light `#F59E6C` is fill only.
The same applies to `good` (`#1B6F46`) on `good-soft`.

## Type

- **Literata** (serif, OFL) for page titles, household names and KPI figures: reads like a client file, not a terminal.
- **Onest** (sans, OFL) for UI text, tables and buttons. Tabular numbers everywhere numbers line up.
- Both self-hosted with `next/font`; the landing page reuses the same woff2 files in `docs/fonts/` with the OFL text.

## Layout

- Top bar: mark and wordmark on the left, four text tabs in the middle (Portfolio, Households, Next best action, Campaigns), Sample/Live switch and theme toggle on the right. Under 900 px the tabs become a horizontally scrolling strip under the bar.
- No left sidebar. Content sits in a 1200 px column on oat paper.
- Household view is a two-column "dossier": relationship rings and balances on the left, scores, drivers and the AI summary on the right. On phones it stacks.
- The NBA queue is a ranked list of offer rows with an apricot expected-value bar; selecting rows reveals an action bar (assign, suppress, export).
- Landing page: hero with the headline on the left and a framed app screenshot on the right, then a "how it works" strip of four numbered steps, then captioned screenshots.

## Motion

- 160 ms fades on tab change, skeleton shimmer while Live queries run, staged progress steps for AI calls.
- `prefers-reduced-motion` turns shimmer and transitions off. Entry animations use `animation-fill-mode: backwards` so drawers aren't trapped under the header.

## What it avoids from live packs

- No dark-first graphite shell, amber/lime/cobalt/maroon brand colors, or sidebar navigation used by other packs.
- No Space Grotesk, IBM Plex, Bricolage, Sora, Figtree, Manrope or Geist.
- No hero of KPI tiles on a dark band; the hero here is light paper with a single framed screenshot.

## Phones and accessibility

- No key number hides behind horizontal scroll at 390 px. The households list, the NBA queue, the campaign heatmap, the campaigns table and the portfolio attrition table are tables from `md`; below `md` each becomes a `.rows` list that shows the same figures (deposits, expected value, response rate, accepted). The only horizontal scroller on phones is the tab strip.
- No horizontal page scroll at 390 px.
- Smallest text is 11 px (eyebrows, the wordmark caption, heatmap touch counts, chart ticks).
- WCAG AA in both themes. When a pairing fails, darken the text token and keep its hue rather than changing the palette. Chart legend labels use `ink`, not the series color. Heatmap shading caps at 45% spruce so ink text stays readable on the darkest cell.
- Interactive things are real `<button>`, `<a>`, `<input>` or `<select>`. If a clickable card or row is ever added, give it `role="button"`, `tabIndex=0` and Enter/Space handling.
- Hover `title`s carry secondary detail only (account ID and open date, a heatmap cell's touch and accept counts); the figure each one describes stays visible.
- `app/not-found.tsx` keeps the shell and links back to Portfolio and the household list; `app/icon.svg` is the logo mark.
