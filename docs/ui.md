# UI rules (web, desktop app, phone apps)

Taskdesk uses one look everywhere: the shadcn style, built in our own CSS (`web/styles.css`, no Tailwind, no component
library), in Taskdesk's warm stone colors and Geist. The shared rules are the block "Shared parts in the shadcn style"
at the end of `web/styles.css`; shared React parts are in `web/ui.tsx`. The iPhone (`ios/Taskdesk/Theme.swift`) and
Android (`android/…/Theme.kt`) apps use the same colors, radii and button kinds.

## Rules

1. **Buttons.** One primary (dark) button per area. Row actions are outline buttons (`.btn`), minor ones ghost
   (`.btn.ghost`), destructive ones red (`.btn.danger`). No action is plain text. Heights: 36 px (`.btn`) or 32 px
   (`.btn.sm`); icon buttons 32 px.
2. **Form controls are ours.** Never the browser's own select arrow, checkbox, radio, file button or disclosure
   triangle: the shared CSS draws every `<select>`, checkbox, radio, `input[type=file]` and `<summary>`. Switches are
   `input.switch` (primary color when on).
3. **Short text.** A group shows its title and at most one short line. Longer help goes behind an ⓘ (`InfoTip` in
   `web/ui.tsx`); `SetGroup`'s `note` does this by itself when the note is longer than one line.
   The iPhone app does not use an ⓘ: its settings keep the full footer text (iOS convention).
4. **Rows.** The name first, its meta under it; a state is a badge (`.badge`, `.badge.outline`, `.badge.ok`,
   `.badge.bad`), not a long "a · b · c" text on the right. The row's main action is an outline button; the rest goes
   into its ⋯ menu.
5. **Colors.** Only the tokens of `design/tokens.json` (generated into `web/tokens.css`, `node scripts/tokens.mjs`). Green means live or connected, red means failed or
   destructive; nothing else is colored.
6. **Type.** Only the sizes of the type scale (`--fs-*`). Page titles `--fs-2xl`, group titles `--fs-lg`, body
   `--fs-md`, meta `--fs-sm`.

A new page or component follows these rules from its first version; screenshots of every UI change (light and dark)
go into its PR.

## Design lint

`pnpm design:check` (CI, job "Typecheck, test, build") reads web, iOS and Android and fails on new raw colors,
font sizes, radii, z-index values, fixed inline styles, inline `<svg>` outside `web/icons.tsx`, own dialogs and
`var(--…)` names that no file defines. Today's findings are in `design/lint-baseline.json`; the counts may only go
down: after a fix run `node scripts/design-lint.mjs --update`. `--list` prints every finding. A value that must
stay gets `design-lint: allow <reason>` on its line. Rules and tests: `scripts/design-lint.mjs`.
