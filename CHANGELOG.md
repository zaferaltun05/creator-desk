# Changelog

## [1.1.1] - 2026-12-23
Fixes from the review of 1.1.0.
### Fixed
- **Merging a backup** deleted shots, media and checklists that were newer than the backup. Own templates were lost in a restore.
- **Restore** checks every record first. Foreign ids could carry markup into the page. Large backups can be restored now; before, the program refused what it had exported.
- **ZIP size limit** could be bypassed with false sizes in the header.
- **Money:** amounts in different currencies were added up and shown in dollars.
- **Teleprompter:** the scrolling text drifted away from the marked block; a change of speed jumped to another place; a section name on its own line was read out; unsaved text was not shown.
- **Script form:** typed text was lost when anything else on the page changed.
- **New project, idea, sponsor and media** use real forms with all fields. Title, platform and date of a project can be edited; projects, ideas and media can be deleted.
- **Ideas** whose project is deleted return to the backlog.
- Dates and numbers are checked; errors are shown instead of being lost.
- **Turkish:** stages, checklists, states and error messages were English.
- **CSV:** text that looks like a formula stays text.
- Keyboard use, contrast and narrow windows.
### Changed
- The data folder lies next to the program and no longer depends on the folder of the terminal.
- `GET /api/state` returns `finance` (one entry for each currency) instead of `financeSummary`.
- The package contains the documents; packaging no longer needs PowerShell.

## [1.1.0] - 2026-12-23
### Added
- **Full-Screen Teleprompter Studio Mode** (`src/core/teleprompter.ts` + UI overlay):
  - Parses Hook, `[Section]`-tagged Body cues, and CTA into timed cue blocks.
  - Adjustable WPM (80–260), adjustable font size (28–64px), horizontal **Mirror Mode** (`scaleX(-1)`) for beam-splitter rigs, live elapsed/total timer, active section highlight, and keyboard shortcuts (`Space`, `↑`/`↓`, `M`, `R`, `Esc`).
- **Shot-List & B-Roll Checklist** (`shots` SQLite table + API + UI):
  - Tie `A-Roll`, `B-Roll`, `Screen`, `Audio`, and `Overlay` shots directly to `Hook`, `Body`, or `CTA` script sections with camera notes, duration, and completion progress.
- **Sponsorships & Revenue/Budget Tracker** (`sponsors` SQLite table + `getFinanceSummary()`):
  - Track brand deals (`Lead` -> `Contracted` -> `DraftSent` -> `Approved` -> `Paid`), fees, expenses, due dates, and automatic net profit KPIs.
- **Publish Checklist Templates** (`checklist_items` table):
  - Built-in 1-click templates (`YouTube 16:9 Launch`, `Short-Form Vertical`, `Sponsored Video QC`) with idempotent application and progress tracking.
- **RFC 5545 iCalendar (`.ics`) Export** (`src/core/icsExporter.ts`):
  - Exports scheduled content projects and sponsorship deliverable deadlines with proper text escaping, UTF-8 support, and 75-octet line folding.
- **Verified JSON & ZIP Studio Backup/Restore** (`src/core/backup.ts`):
  - Zero-dependency ZIP archive export (`studio.json` + `SHA256SUMS.txt`) and verified restore (`replace` / `merge` modes) with CRC-32, SHA-256 tamper detection, Zip Slip blocking, and zip bomb limits.
- **51 Unit & Integration Tests + Headless Browser E2E** (`tests/*.test.ts` + `scripts/ui-check.mjs`).

## [1.0.0] - 2026-12-23
### Added
- Initial release with SQLite WAL store, Kanban production pipeline, script WPM estimator, ideas backlog, platform media spec checker, CSV export, EN/TR localization, Light/Dark themes, and hardened `127.0.0.1` HTTP server.
