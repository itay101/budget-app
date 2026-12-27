# Mint: the budget app's design language

Mint replaced the copied Atlassian theme in December 2026 (#292). The idea in one line: **calm and clear**. Warm paper, one deep teal, and colour only where money needs attention. Every token lives in `src/app/globals.css` (`@theme`); use the Tailwind utilities, never raw hex values in components.

## Colour

### Brand

| Token | Hex | Use |
|-------|-----|-----|
| `brand-50` | `#E6F2EE` | Active navigation, soft highlights |
| `brand-100` | `#CFE8DF` | Badges on brand-50 |
| `brand-700` | `#0C735F` | Primary buttons, links, focus rings |
| `brand-800` | `#0B6654` | Hover |
| `brand-900` | `#094F42` | Pressed, text on brand-50 |

### Neutrals

A full scale from `neutral-0` (`#FFFFFF`, surfaces) through `neutral-100` (`#F2F4F0`, the page's paper) and `neutral-200` (`#E1E5DE`, borders) to `neutral-600` (`#56615A`, secondary text) and `neutral-800` (`#1F2A24`, primary text). All of 50 to 900 are defined, so no Tailwind default grey shows through.

### Contrast

Text meets WCAG AA (4.5:1). `neutral-500` (`#646E67`) is the lightest text colour: use it for muted text such as zero amounts, closed accounts and hints. `neutral-400` (`#9AA39C`) is under 3:1, so keep it for borders, placeholders and disabled controls, never for text or an icon someone needs to see. `brand-700` was darkened from `#0E7C66` so teal text passes on `brand-50` and borders too.

### Money states

Colour means something about money, so it is reserved for it.

| Token | Hex | Meaning |
|-------|-----|---------|
| `success` | `#1E7A45` | Funded, positive where it matters |
| `warning` | `#8A5A0B` | Short of target, credit to cover |
| `danger` | `#B42D2D` | Overspent, negative balance, errors |

Ordinary balances are neutral text; only a negative one turns red. Each `target-*` status has a solid, a `-bg` tint and a `-fg` text colour for chips.

### Charts

`series-1` (teal `#0C735F`) then `series-2` (orange `#D9822B`). Never use status colours for series.

## Type

**Rubik** for everything, loaded by `next/font` with Latin and Hebrew subsets, so English and Hebrew share one look. Figures are tabular across the app so amounts line up.

| Role | Size / line | Weight |
|------|-------------|--------|
| Display | 35 / 40 | 500 |
| Heading 1 | 29 / 32 | 700 |
| Heading 2 | 24 / 28 | 500 |
| Heading 3 | 20 / 24 | 500 |
| Body | 14 / 20 | 400 |
| Small | 12 / 16 | 400 |

## Shape and space

- Corners: `rounded-sm` 8px for controls, `rounded-lg` 12px for rows and cards, `rounded-xl` 16px for panels, `rounded-full` for chips.
- Spacing on an 8px grid: `100` 8px, `200` 16px, `300` 24px, `400` 32px.
- Touch targets at least 36px tall in lists, 40px for navigation.

## Principles

- **One thing loud per screen.** Ready to Assign on the budget, the balance on a register. Everything else is quiet.
- **Read first, edit on tap.** Rows show values; inputs appear when you choose to change something.
- **Colour only for money.** Don't decorate with status colours.
- **Mirror, don't translate layouts.** Use logical utilities (`ms-`, `ps-`, `start-`, `text-start`) so Hebrew mirrors cleanly; keep amounts `dir="ltr"`.
- Don't use colour alone to convey meaning: pair it with a word or icon.
- Keep text contrast at 4.5:1 or better.
