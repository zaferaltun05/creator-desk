# Changelog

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
