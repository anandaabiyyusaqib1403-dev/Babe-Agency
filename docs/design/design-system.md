# BABE STUDIO design system

## Purpose and visual direction

BABE AGENCY uses a full light, Premium Editorial SaaS direction: warm white canvas, white work surfaces, forest green actions, and quiet neutral dividers. The existing system sans-serif stack stays in place; no font files or font network requests are added. The original logo assets provide the editorial brand character. ENERGY 1 / RHYTHM 2 / MOTION 1 means calm controls, compositions suited to each workflow, and motion restricted to feedback and overlays.

The layout favors real client/content/task information already available in the application. The dashboard keeps current database-driven summaries; it does not insert demo totals or fabricated financial KPIs. Nonexistent modules show explicit foundation placeholders with no simulated records.

## Shell and hierarchy

- One global sidebar groups Studio, Weekly Work Planner, content and publishing, performance, Leader Hub, finance, documents, and settings.
- Sidebar state uses the existing shell provider. Workspace pages use the same `WorkspaceShell`; client detail routes do not switch navigation. Permission filtering remains in the navigation access model, including saved-page links and unavailable features.
- The top bar shows breadcrumb context, the existing task search entry point, task-reminder link and a profile menu for profile/security/sign-out.
- Main content has a restrained page heading and flexible width. Dense lists and tables keep their own horizontal overflow. A right-side detail panel is a reusable pattern and is used only where a page has meaningful detail content.
- At widths up to 800px the sidebar becomes a modal navigation drawer with Escape dismissal, focus containment, inert background content, a close control, and body/content scroll locking. The main content remains single-column; tables use their own horizontal scroll regions.

## Tokens

Source of truth: semantic CSS variables in `src/app/globals.css`, with shared component and module integration in `src/app/editorial.css`. The palette uses forest `#174C3A`, canvas `#F7F8F6`, white `#FFFFFF`, ink `#17221C`, and secondary text `#59675F`. Surface, foreground, input, ring, success, warning, destructive, and information roles are centralized. Existing `--color-*` names alias these roles so route styles stay compatible. The application enforces light mode; there is no dark-mode switch. Background `--muted` and text `--muted-foreground` are separate roles.

Typography uses Segoe UI with the existing Inter/Helvetica Neue/Arial fallbacks. Default body text is 16px; supporting text is 13px, controls, tables, labels, and navigation are 14px, card headings are 17px, section headings are 22px, and page titles scale from 30px to 34px. Mobile inputs use 16px to avoid automatic zoom. Financial values and metrics use tabular numerals. Spacing follows the existing 4px scale with 20px card padding and 24px section gaps. Controls are at least 44px high; cards use 12px corners, controls approximately 9px, and only floating menus/dialogs receive elevated shadows.

## Accessibility baseline

- Calculated contrast: body on canvas 15.38:1; secondary text on white 5.95:1 and on the secondary surface 5.32:1; white on forest buttons 9.85:1; semantic status text on corresponding surfaces 5.96:1 or better. Focus on white is 5.06:1, input boundary on white 3.20:1. These are token pair checks, not a claim of an entire application accessibility certification.
- Keyboard focus is visible, shared Dialog and Drawer overlays contain focus and restore it to the trigger, and reduced-motion preferences are respected.
- Task forms use persistent Indonesian labels, visible required markers, plain-language options, and examples. Task tables name and expose their horizontal scrolling regions to keyboard users.
- These shared defaults are not a claim that every route has passed WCAG 2.2 AA. Route-specific colors, responsive behavior, and assistive-technology output still need validation.

## Component set

Reusable primitives are in `src/components/ui.tsx` and `ui-overlays.tsx`:

- Form: `Button` (including loading state), `Input`, `Textarea`, `Select`, `Checkbox`, `Radio`, `SearchBar`, `FilterBar`.
- Structure: `Card`, responsive `Table`, `Pagination`, `Breadcrumb`, `PageHeader`, `DetailPanel`, `Tabs`, `Dropdown`.
- Feedback: `Badge`, `Avatar`, `Alert`, `Tooltip`, `Skeleton`, `LoadingState`, `EmptyState`, `ToastProvider`, `useToast`.
- Overlays: `Dialog`, `Drawer`, `ConfirmationDialog`, dismissible `Toast`. Dialog and Drawer exclude hidden/non-visible controls from the focus cycle, inert background siblings, lock page scrolling, support Escape, and restore focus.

Use native links for navigation and buttons for actions. A card is not clickable unless rendered as an actual link/button. The table wrapper has a keyboard-focusable horizontal scroll region and a label. Components keep labels/errors in text and do not rely on color alone. See `component-library.md` for state contracts.

## State and behavior principles

- Default, hover, active, focus-visible and disabled are distinct. Loading buttons disable repeat submits and announce busy state; server success must be confirmed by the caller before success feedback is shown.
- Field errors remain next to the associated input. Important failures use inline `Alert`/error text; toast is supplemental.
- Empty, loading and error states explain what happened or what action is available. Placeholders say that a module is not implemented and do not fabricate data.
- Motion is short and purposeful; transform/opacity are used for overlays and toasts. `prefers-reduced-motion: reduce` removes nonessential motion.
- Floating profile/dropdown disclosures retain native `details`/`summary` semantics and close on outside pointer input or Escape, restoring trigger focus for Escape. Loading buttons retain disabled/busy semantics and gain a small progress indicator. Tooltips appear on hover and focus within. Skeleton movement stops after three cycles; reduced motion removes it entirely.
- Responsive behavior, timing and keyboard handling are in `micro-interactions.md`.

## Design boundaries

Finance navigation remains gated by the existing finance capabilities. Adding sidebar links does not change server authorization or route behavior; navigation visibility is not an authorization boundary.

This foundation does not add operational features, database changes or production deployment. Existing content, client, review, performance, report, document, task and invoice screens remain backed by their existing source. Protected-page visual regression still requires an authenticated browser session; this document does not claim every route has been visually tested.
