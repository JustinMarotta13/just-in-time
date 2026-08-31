# MEMORY

## 2026-04-27 — Change "due today" card color from orange to yellow

**What changed:** Swapped all `orange-*` Tailwind classes in the `getTodoDueChrome` "today" urgency block to `yellow-*` so "due today" cards are visually distinct from the dark-red "past due" cards. Files: `web/src/components/TodoKanbanBoard.tsx`.

## 2026-04-27 — Fix todo due-date off-by-one + today=orange overdue=red

**What changed:** Fixed dueDate displaying one day early (e.g. selecting Apr 28 showed Apr 27). Root cause: `new Date("2026-04-28")` creates UTC midnight; client in EDT (UTC-4) shifts to previous day. Server now stores date-only values as noon UTC via `parseDueDateToUTC`; client extracts `yyyy-MM-dd` prefix from ISO strings via `extractLocalDateStr` for display and edit pre-fill. Migrated all 9 existing DB records from midnight→noon UTC. Changed "due today" card chrome from yellow to orange (overdue stays red).

**Files:** `web/src/app/api/todos/route.ts`, `web/src/components/TodoKanbanBoard.tsx`

## 2026-04-27 — Due-today / past-due card fills: opaque bg

**What changed:** Removed alpha from urgency card backgrounds (`bg-yellow-950/92` → `bg-yellow-950`, `bg-red-950/90` → `bg-red-950`) so the fill does not blend with the blue column; the yellow/red read correctly without hovering.

**Files:** `web/src/components/TodoKanbanBoard.tsx`

## 2026-04-27 — Due-today card: yellower surface (yellow-950)

**What changed:** Todos with a due date before today (local calendar), in non-Done columns, use a dark red surface (`red-950` / `red-900` border) and muted red text; “due today” uses a separate highlight (later tuned to `yellow-950`). Shared `parseTodoDueLocalDay` drives both checks; `getTodoDueChrome` centralizes class strings.

**Files:** `web/src/components/TodoKanbanBoard.tsx`

## 2026-04-27 — Darken “due today” todo card styling

**What changed:** Replaced bright `orange-600` due-today cards with `orange-950/90` surface, muted `orange-800` border, and softer orange text tokens so the highlight matches the rest of the dark UI.

**Files:** `web/src/components/TodoKanbanBoard.tsx`

## 2026-04-27 — Kanban column ring clipping + due-today todo cards

**What changed:** Kanban column drag-over highlight now uses an inset ring so it is not clipped by `overflow-hidden`. Todos due today (local calendar day, excluding Done column) use a dark orange surface (`orange-950`) with muted borders and text for contrast in the dark theme.

**Why:** Tailwind’s default `ring-*` draws outside the box; on the same element as `rounded-lg overflow-hidden`, the ring was visibly cut off at the top and bottom on both Jira and Todo boards.

**Files:** `web/src/components/JiraKanbanBoard.tsx`, `web/src/components/TodoKanbanBoard.tsx`

## 2026-04-27 — Match Todo kanban layout to Jira kanban + full-height columns

**What changed:** Aligned the Todo kanban board's spacing, width, and height behavior to match the Jira kanban board on the home page, and made columns stretch to fill the remaining viewport height.

**Why:** The Todo board was narrower (`max-w-[1200px]`) and height-capped (`h-[60vh] max-h-[700px]`), making it feel cramped compared to the Jira board which uses `w-[95vw]`. Users should not need to scroll the page; instead individual columns scroll internally.

**Details:**
- Changed `main` in `web/src/app/todos/page.tsx` from `overflow-y-auto p-6` to `overflow-hidden flex flex-col items-center pt-6 pb-4 px-6`; swapped `max-w-[1200px] mx-auto` wrapper to `w-[95vw] flex-1 flex flex-col min-h-0`.
- Changed `TodoKanbanBoard` root div to `flex flex-1 flex-col gap-4 min-h-0` and board row from `h-[60vh] max-h-[700px] min-h-[500px]` to `flex-1 min-h-0` so columns fill all remaining vertical space.
- Each column already had `overflow-y-auto` on its card list, so individual columns scroll independently.

**Files:** `web/src/app/todos/page.tsx`, `web/src/components/TodoKanbanBoard.tsx`

## 2026-04-27 — Add custom favicons for Chrome

**What changed:** Moved favicon files from `~/Downloads/favicon_io` into the Next.js project and wired up metadata.

**Why:** Chrome needs favicon files served from the correct locations and referenced via `<link>` tags to display them.

**Details:**
- Placed `favicon.ico` in `web/src/app/` (Next.js App Router auto-discovery).
- Created `web/public/` and placed PNG icons (`favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon.png`, `android-chrome-192x192.png`, `android-chrome-512x512.png`) and `site.webmanifest` there.
- Added `icons` and `manifest` fields to the `metadata` export in `web/src/app/layout.tsx`.

**Files touched:** `web/src/app/favicon.ico`, `web/public/*`, `web/src/app/layout.tsx`

## 2026-04-22 — Replace "New Todo" button with FAB in To Do column

**What changed:** Removed the header-level "New Todo" button and added a floating action button (white circle, black plus icon) at the bottom-right of the To Do column.

**Why:** User preferred an in-column FAB over a separate header button.

**Details:**
- Removed the `<button>` with `Plus` icon + "New Todo" text from the header bar between the title and the kanban grid.
- Added an absolutely positioned `<button>` (`h-9 w-9 rounded-full bg-cta text-cta-text`) anchored `bottom-3 right-3` inside the To Do column only (`columnId === "TODO"`).
- Column wrapper gained `relative` positioning to anchor the FAB.
- Hover scales up (`hover:scale-110`), press scales down (`active:scale-95`).
- Added `openCreateModal` to `renderColumn` useCallback deps.

**Files touched:**
- `web/src/components/TodoKanbanBoard.tsx`

## 2026-04-22 — Remove grabber pill oval and improve visibility

**What changed:** Removed the rounded-full background pill from kanban column reorder grabbers; icon is now bare with brighter default color.

**Why:** User disliked the oval shape and found it hard to see across different column background colors.

**Details:**
- Removed `rounded-full bg-surface-highlight/80 h-6 min-w-[2.75rem] px-3` (the oval pill) from both `TodoKanbanBoard` and `JiraKanbanBoard` grabber divs.
- Replaced with minimal `p-1` padding — just the icon, no visible container.
- Bumped default icon color from `text-content-ghost` (75 85 99) to `text-content-subtle` (107 114 128) so it's visible on all column backgrounds (dark grey, dark navy, dark green).
- Slightly increased icon size from `h-2.5` to `h-3.5` to compensate for loss of pill chrome.
- Hover still brightens to `text-content-base`; active drag state still uses `text-primary-400`.

**Files touched:**
- `web/src/components/TodoKanbanBoard.tsx` — grabber styling
- `web/src/components/JiraKanbanBoard.tsx` — grabber styling

## 2026-04-22 — Color token consolidation and Todos kanban legibility fix

**What changed:** Replaced all hardcoded Tailwind colors with CSS-variable-backed tokens and fixed legibility of blue/green subtexts on the Todos kanban board.

**Why:** User feedback: blue and green subtexts on the Todos kanban were hard to read against tinted column backgrounds; the Jira kanban was easier to read. Every color should be a CSS variable so changing one value propagates everywhere.

**Details:**
- **Legibility**: Todo board column titles changed from `text-primary-400`/`text-success-400` to `text-foreground` (white), matching the Jira board pattern. Card descriptions bumped from `text-content-ghost` to `text-content-muted` for better contrast on tinted backgrounds.
- **New CSS variables**: Added `--success-100`, `--success-300` (replaced hardcoded `text-green-300`), `--warning-200`/`--warning-border`/`--warning-bg` (replaced hardcoded amber), `--cta-bg`/`--cta-text`/`--cta-hover` (replaced hardcoded `bg-white`/`text-black`/`bg-gray-200` buttons).
- **New Tailwind tokens**: `success.100`, `success.300`, `warning.*`, `cta.*` in `tailwind.config.ts`.
- **Hardcoded color elimination**: Replaced `bg-white`/`text-black`/`bg-gray-200` → `bg-cta`/`text-cta-text`/`bg-cta-hover` across all button instances; `text-green-300` → `text-success-300`; `bg-black/*` overlays → `bg-background/*`; `border-white/*` → `border-foreground/*`.
- **TeamUsageDashboard cleanup**: Converted ~100 `[rgb(var(...))]` arbitrary-value classNames to proper Tailwind token classes (e.g. `text-[rgb(var(--content-muted))]` → `text-content-muted`).
- **Dead code noted**: `JiraSidebar.tsx` is never imported and still uses hardcoded light-theme colors; left untouched as it's unused.

**Lesson:** Column title text using accent colors (blue/green) on dark tinted backgrounds creates poor contrast; use `text-foreground` for titles and reserve accent colors for small icons/badges only. Button and overlay colors should go through the same CSS-variable → Tailwind token pipeline as everything else so a single theme change propagates globally.

**Files touched:**
- `web/src/app/globals.css` — added success-100/300, warning-*, cta-* CSS variables
- `web/tailwind.config.ts` — wired new variables into Tailwind tokens
- `web/src/components/TodoKanbanBoard.tsx` — legibility fix + replaced hardcoded colors
- `web/src/components/JiraKanbanBoard.tsx` — replaced text-green-300 + bg-white/text-black
- `web/src/app/todos/page.tsx` — replaced hardcoded button colors
- `web/src/app/page.tsx` — replaced hardcoded button colors
- `web/src/components/Calendar.tsx` — replaced hardcoded overlay/button colors
- `web/src/components/TeamUsageDashboard.tsx` — converted arbitrary-value classNames to tokens + replaced hardcoded bg-black/text-white/amber

## 2026-04-21 — Kanban column refinements (card contrast, link colors, spinners, order)

**What changed:** Improved kanban card contrast, made ticket links white, fixed blue spinners, reordered default columns, and added per-column time badges.

**Why:** User feedback: cards on blue/green columns were hard to read; ticket links should be white in B&W theme; blue spinners clashed; default order should be Backlog first.

**Details:**
- Card backgrounds now match column hue: In Progress cards use `bg-primary-900/50`, Done cards use `bg-success-900/50`, Backlog stays `bg-surface-highlight`
- Hover states per column: In Progress `hover:bg-primary-800/40`, Done `hover:bg-success-800/40`
- Ticket links changed from `text-primary-400` to `text-foreground` (white) across both kanban boards
- Time badge per column: In Progress uses brighter `bg-primary-700 text-primary-100`, Done uses `bg-success-700 text-success-400`
- Default column order changed to Backlog → In Progress → Done on both boards
- All blue spinners (`text-primary-500`) replaced with grey (`text-content-muted` / `border-content-muted`)

**Files touched:**
- `web/src/components/JiraKanbanBoard.tsx` — per-column card bg/hover/timeBadge, white links, default order
- `web/src/components/TodoKanbanBoard.tsx` — per-column card bg/hover, white links
- `web/src/components/Calendar.tsx` — spinner color
- `web/src/app/logs/page.tsx` — spinner color

## 2026-04-21 — Modern black & white theme overhaul

**What changed:** Redesigned the app's visual theme to a cleaner B&W aesthetic with color-coded kanban columns.

**Why:** User requested a modern monochrome look with colored kanban columns, borderless components, and white primary buttons.

**Details:**
- Kanban column backgrounds: In Progress → dark navy (`--column-progress: 17 24 50`), Backlog/Todo → dark grey (existing `surface-elevated`), Done → dark green (`--column-done: 12 28 18`)
- Primary buttons: changed from blue (`bg-primary-600`) to white bg / black text across all pages
- Removed borders from: kanban columns, kanban cards, modals, form inputs (text/textarea/select), filter chips, stat cards, header bars, table containers, worklog rows
- Kept borders on: calendar grid lines (day separators, hour rows), datetime-local inputs (essential for date/time UX)
- Headers changed from `bg-surface-base` + `border-b` to `bg-surface-elevated` (visual separation via bg contrast, no border)
- Nav links changed from blue (`text-primary-400`) to grey (`text-content-muted`) with white hover
- Drag-over state on kanban columns changed from border to `ring-2 ring-primary-500/50`
- Calendar event colors preserved (blue for tracked, green for Tempo, grey for calendar-only)
- Focus states on inputs changed from `focus:border-primary-500` to `focus:ring-1 focus:ring-primary-500`

**Files touched:**
- `web/src/app/globals.css` — added `--column-progress` and `--column-done` CSS variables
- `web/tailwind.config.ts` — added `column.progress` and `column.done` color mappings
- `web/src/components/JiraKanbanBoard.tsx` — column backgrounds, borderless cards/chips
- `web/src/components/TodoKanbanBoard.tsx` — column backgrounds, borderless cards/modal/inputs, white buttons
- `web/src/components/Calendar.tsx` — borderless toolbar buttons/text inputs/dropdowns, white save buttons
- `web/src/app/page.tsx` — borderless header/cards/inputs, white buttons, grey nav links
- `web/src/app/todos/page.tsx` — borderless header, grey nav links, white active tab
- `web/src/app/logs/page.tsx` — borderless header/stat cards/table/session cards
