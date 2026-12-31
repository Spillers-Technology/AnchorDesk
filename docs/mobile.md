# Mobile support — a hard requirement

AnchorDesk's web client is **mobile-first**: every view must remain usable on a
360px-wide touch screen. This is a standing engineering requirement, not a
feature that shipped once — UI changes are verified at phone widths before they
merge (see [Verifying](#verifying-the-matrix) below and the PR checklist).

## Supported device classes

| Class | Widths | Representative devices | What must hold |
|---|---|---|---|
| Phones | 360–430px | Galaxy S-class (360), iPhone 15 (393), Pixel 8 (412) | Everything usable; dialogs full-screen; no horizontal page scroll |
| Folded foldables | 344px | Galaxy Z Fold cover screen | Same as phones — this is the narrowest supported viewport |
| Unfolded foldables / small tablets | 600–900px | Z Fold open (~717), Surface Duo, iPad Mini | Windowed dialogs return; ticket sections replace the desktop side panel; falls out of `sm`–`md` handling with no dedicated code path |
| Desktop | 900px+ | — | Unchanged |

## Breakpoint strategy

MUI's default breakpoints, used consistently:

- **`xs` (<600px) = phone.** Dialogs go full-screen via the shared
  [`useIsPhone()`](../web-client/src/theme/useIsPhone.ts) hook
  (`fullScreen={isPhone}` on `TicketDialog`, the email composer,
  `CreateTicketDialog`, `RunScriptDialog`, the Ticket Sync connection/job
  editors, and sync run history). Paddings compact
  (`p: { xs: 1.5, sm: 2, md: 3 }` on main), secondary actions collapse to
  icons, master/detail layouts stack.
- **`sm`–`md` (600–900px) = foldable/tablet.** Windowed dialogs with 8px
  margins (theme-level override), two-column grids where they fit.
- **`lg`+ = desktop.** Fluid Kanban columns, side-by-side ticket layout.

Reports keep one chart per row at `xs`, with management summary tiles before
the plots. Their chart/table bodies own any horizontal scrolling; changing to
the accessible table view must not widen the page. The TIME calendar follows
the same containment rule for its 680px day track and 900px ticket SLA track.

Division of labor: **the theme owns dialog chrome and typography scaling**
(`buildTheme()` in [`theme.ts`](../web-client/src/theme.ts) — responsive
`MuiDialog`/`MuiDialogTitle`/`MuiDialogContent` overrides plus
`responsiveFontSizes`); **components own layout** via `sx` breakpoint objects
and `useIsPhone`.

## Touch rules (apply to all future UI work)

1. **No hover-only affordances.** Anything revealed on `:hover` must also be
   reachable on touch — use `@media (hover: none)` to keep it visible (see the
   Kanban card close button in `KanbanBoard.tsx`) and wrap hover styling in
   `@media (hover: hover)` so touch devices don't get sticky hover states.
2. **Every wheel/hover interaction needs a touch equivalent.** Handle
   `pointercancel` for custom gestures so controls stay usable after interruption.
3. **Interactive targets ≥ 40px** on touch-primary layouts.
4. **No horizontal page scroll, ever.** Wide content (tables, Kanban columns)
   scrolls inside its own `overflowX: "auto"` container. Watch for the two
   classic causes: a flex item missing `minWidth: 0` (App.tsx `main`), and a
   `Grid container` as a direct `Stack` child (Stack's child-margin shorthand
   zeroes the Grid's negative margin — wrap the Grid in a `Box`).
5. **Test with touch device profiles** (`isMobile: true, hasTouch: true`), not
   just a narrow window — hover media queries and touch actionability differ.
6. **Tables prioritize before they scroll.** In the admin console a row keeps its
   name, status and actions at phone width; secondary columns take
   `sx={hideOnPhone}` (`components/admin/kit.tsx`), and a table whose every
   column is a control (Users) renders as cards under `useIsPhone()`. Anything
   that explains a state — an error reason, a failing mailbox — is printed, not
   tooltip-only.

## Verifying (the matrix)

The capture harness screenshots every key view across five touch device
profiles with a fully mocked API — no backend or database needed:

```bash
cd web-client && npm run dev        # terminal 1
node docs/scripts/capture-mobile-media.mjs   # terminal 2
```

Playwright is loaded externally (never a package.json dependency) — see
[docs/scripts/README.md](scripts/README.md) for setup. Output lands in
`docs/assets/screenshots/mobile/` (gitignored working artifacts;
`ANCHORDESK_CAPTURE_OUT` overrides). Filter while iterating:

```bash
ANCHORDESK_CAPTURE_DEVICES=galaxy ANCHORDESK_CAPTURE_VIEWS=admin-ticket-sync,ticket-sync-run-detail \
  node docs/scripts/capture-mobile-media.mjs
```

Review every shot for: no horizontal page scroll, full-screen dialogs with a
reachable close, visible touch affordances, nothing clipped at the right edge.
A vitest guard (`dialogsFullScreen.mobile.test.tsx`) additionally asserts in CI
that the create-ticket, run-script, advanced-filter, ticket-cockpit, Ticket Sync
connection/job editor, and sync run-history dialogs render full-screen at phone
width. The Ticket Sync matrix currently includes its consolidated admin page,
both editors, run history, and expanded record activity. The 2.6 relations
matrix adds the merge dialog (`ticket-merge-dialog`), the same dialog with
acknowledgement checkboxes showing (`ticket-merge-warnings`), and the ticket
hierarchy panel with its parent picker and child list (`ticket-children`).
The 2.7 requester matrix adds the separate portal bundle's magic-link login,
ticket list, new-request form with KB deflection, public conversation, comment
composer, and attachment flow (`portal-login`, `portal-tickets`,
`portal-new-ticket`, `portal-ticket`, `portal-comment`, and
`portal-attachment`).

The 2.7 reporting matrix adds `reports` plus a separately scrolled capture for
each report (`reports-volume`, `reports-durations`, `reports-sla`,
`reports-backlog`, `reports-team-throughput`,
`reports-assignee-throughput`, and `reports-time-company`). It also adds
`time-day` and `time-sla`. The day fixture is intentionally only four logged
hours inside the explicit default eight-hour day, so leading, interior, and
trailing gaps must all be visible. The SLA fixture includes lifecycle facts,
two frozen target snapshots, and breach points. Every matrix capture runs a
document-width assertion before writing the screenshot.

CI runs every view at three representative widths: Galaxy (the primary phone
path), folded foldable (the narrowest supported viewport), and unfolded
foldable (the separate windowed-dialog layout path). A full five-device local
run remains required for releases and broad layout changes.

The 2.15.1 `ticket-assignee` view opens Details and the assignee menu with sample portraits and an initials fallback. The ticket workflow test also changes and clears the assignee by touch at 344px.

[Phone assignee picker](assets/screenshots/anchordesk-mobile-assignee.jpg)

The curated 2.2 release proof below shows the selected-device Network flow at
360px, including touch map controls and the provider identities attached to the
local device record.

<a href="assets/screenshots/anchordesk-mobile-network-selected.jpg"><img src="assets/screenshots/anchordesk-mobile-network-selected.jpg" width="360" alt="AnchorDesk Network view on a phone with a selected firewall, touch map controls, and Tactical plus NinjaOne external references" /></a>

What screenshots can't show, check by hand in devtools device emulation:
map pinch-zoom, Kanban long-press drag, on-screen keyboard vs. the
full-screen composer.

## Rules for future views

- Any new view or dialog **must be added to the view list in
  `docs/scripts/capture-mobile-media.mjs`** (and its data to
  `docs/scripts/mock-api.mjs`) and pass the matrix at 360px before merge.
- UI PRs include at least one phone-width capture as evidence
  (see `.github/PULL_REQUEST_TEMPLATE.md`).

## Known limitations / future work

- The **legacy DataGrid table view** (`TicketTable.tsx`, off by default behind
  Admin → Interface) keeps its desktop-oriented fixed column widths; it
  touch-scrolls but is not a mobile surface. Cards/Kanban are the phone views.
- **No PWA manifest yet** (add-to-home-screen installs work but without
  standalone mode); candidate follow-up.
- **Visual review remains manual**: CI fails on document-level horizontal
  overflow across three representative widths, but screenshots still require a
  human review for clipping, touch affordances, and visual regressions. CI uses
  a hosted runner so Chromium installation does not depend on the self-hosted
  runner.
