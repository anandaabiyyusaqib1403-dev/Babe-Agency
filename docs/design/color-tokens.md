# Color tokens

CSS variables live in `src/app/globals.css`; component and layout applications are in `src/app/app.css`.

## Semantic palette

| Token | Value | Purpose |
|---|---|---|
| `--color-primary` | `#173E31` | Primary actions and brand |
| `--color-primary-hover` | `#234D3E` | Hovered primary actions |
| `--color-primary-active` | `#102E24` | Pressed primary actions |
| `--color-primary-foreground` | `#FFFFFF` | Text/icons on primary actions |
| `--color-background` | `#F5F3ED` | Warm ivory page background |
| `--color-surface` | `#FFFFFF` | Main panel and control surface |
| `--color-surface-elevated` | `#FFFFFF` | Floating menu and elevated surface |
| `--color-surface-muted` | `#EEF2EC` | Quiet surface |
| `--color-text-primary` | `#292F2B` | Primary text |
| `--color-text-secondary` | `#59655C` | Secondary text |
| `--color-text-muted` | `#657168` | Muted metadata |
| `--color-border` | `#DFE3DA` | Neutral boundary |
| `--color-border-strong` | `#C8D1C8` | High-emphasis boundary |
| `--color-focus-ring` | `#234D3E` | Visible keyboard focus |
| `--color-focus-on-primary` | `#DCE8DF` | Keyboard focus on the forest sidebar |
| `--color-success` / `--color-success-text` | `#47795D` / `#315C3E` | Success indicator and readable foreground |
| `--color-warning` / `--color-warning-text` | `#C28C3C` / `#705622` | Warning indicator and readable foreground |
| `--color-danger` / `--color-danger-text` | `#B94C45` / `#8A3F37` | Danger indicator and readable foreground |
| `--color-danger-action` / `--color-danger-action-hover` | `#8B3D35` / `#73332E` | High-contrast destructive action states |
| `--color-info` / `--color-info-text` | `#527B91` / `#345B70` | Information indicator and readable foreground |

`--color-brand-*`, `--color-canvas`, `--color-text`, and `--color-muted` remain compatibility aliases for existing module styles. New and updated shared styles should use the semantic tokens above.

## Measured text contrast examples

| Foreground | Background | Ratio | WCAG AA normal text |
|---|---|---:|---|
| `#292F2B` | `#F5F3ED` | 12.32:1 | Pass |
| `#FFFFFF` | `#173E31` | 11.87:1 | Pass |
| `#DCE8DF` | `#173E31` | 9.41:1 | Pass |
| `#59655C` | `#FFFFFF` | 6.10:1 | Pass |
| `#59655C` | `#F5F3ED` | 5.50:1 | Pass |

These ratios cover only the listed token pairings, not every screen, state, or theme. Verify semantic/status colors and interactive boundaries on each surface; do not treat these examples as proof of full WCAG conformance. Status always includes a readable label and is not conveyed by color alone.

The dark theme is applied with the existing `data-theme="dark"` attribute. It uses `#141A16` for the canvas, `#1B231E` for surfaces, `#E8EEE9` for primary text, `#A7B5AB` for secondary text, `#39463D` for borders, and a lighter `#A9D2B2` focus ring. Status foregrounds and surfaces also switch to dark-theme pairs. Destructive action buttons use a dark red pair that retains white-text contrast in both themes. `--color-primary` stays forest green in both themes.

## Type, spacing and elevation

- Sans stack: Montserrat with a sans-serif fallback; use sans-serif for operational text, data, and forms.
- Type sizes: 16px body, 13px supporting/caption text, 14px controls, tables, breadcrumbs, labels, and navigation, 17px card headings, 22px section headings, `clamp(30px, 2.4vw, 34px)` page titles, and `clamp(30px, 2.5vw, 36px)` KPI values.
- Page titles scale fluidly; the page heading style applies a mobile-specific size where needed.
- Spacing: 4, 8, 12, 16, 20, 24, 32, 40px.
- Radius: 5px small, 9px standard controls/buttons, 12px cards, 16px dialogs/drawers; circular avatar only.
- Shadows: floating menu, toast and dialog only. Standard content cards sit flat on the page.

## State usage

Forest identifies primary navigation/actions; sage marks selected navigation and limited emphasis. Neutral ivory/white surfaces hold data. Warning, success and danger colors are semantic and paired with labels. Avoid using the sage accent for long body text when a darker brand token is required for contrast.
