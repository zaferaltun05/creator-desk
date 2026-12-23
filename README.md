<p align="center">
  <img src="assets/logo.svg" alt="CreatorDesk Logo" width="84" />
</p>

<h1 align="center">CreatorDesk</h1>

<p align="center">
  <strong>Local-first Editorial Storyboard &amp; Production Studio for Content Creators</strong><br />
  Teleprompter · Shot-List &amp; B-Roll · Sponsorship Revenue · iCalendar (.ics) · Verified ZIP Backup
</p>

<p align="center">
  <a href="README.tr.md">Türkçe Dokümantasyon</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="docs/USER_GUIDE.md">User Guide</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

## Screenshots

| Light Mode (EN) — Kanban, Shot-List &amp; Sponsorship Revenue | Full-Screen Teleprompter Studio |
|---|---|
| ![CreatorDesk Light EN](docs/screenshots/creatordesk-light-en.png) | ![CreatorDesk Teleprompter](docs/screenshots/creatordesk-teleprompter-en.png) |

| Dark Mode (TR) — Localized Studio |
|---|
| ![CreatorDesk Dark TR](docs/screenshots/creatordesk-dark-tr.png) |

## Key Features (v1.1.0)

- **Full-Screen Teleprompter Studio:** Parses `Hook`, `[Section]` Body cues, and `CTA` into timed blocks with adjustable WPM (`80–260`), font size (`28–64px`), beam-splitter **Mirror Mode** (`scaleX(-1)`), live elapsed/total timer, active section highlight, and keyboard shortcuts (`Space`, `↑`/`↓`, `M`, `R`, `Esc`).
- **Shot-List & B-Roll Checklist:** Attach `A-Roll`, `B-Roll`, `Screen`, `Audio`, and `Overlay` shots directly to script sections with camera notes, durations, and completion progress.
- **Sponsorships & Studio Revenue:** Manage brand deliverables (`Lead` -> `Contracted` -> `DraftSent` -> `Approved` -> `Paid`), fees, production expenses, due dates, and automatic Net Profit KPIs.
- **Publish Checklist Templates:** One-click launch checklists (`YouTube 16:9 Launch`, `Short-Form Vertical`, `Sponsored Video QC`).
- **Kanban Pipeline & Content Calendar:** 6-stage pipeline (`Idea` -> `Scripting` -> `Filming` -> `Editing` -> `Ready` -> `Published`), platform filters, ideas backlog promotion, and local media resolution/aspect-ratio spec checker.
- **RFC 5545 `.ics` Calendar & Verified ZIP Backup/Restore:** Export scheduled projects & sponsor deadlines to any calendar app (`.ics`) or export/restore the entire studio via SHA-256 & CRC-32 verified `.zip` / `.json` backups.
- **Zero Dependencies & Privacy-First:** Runs on Node.js 24+ (`node:sqlite`, `node:zlib`) on `127.0.0.1` with Host/Origin CSRF guards, EN/TR 100% key parity, and Light/Dark themes.

## Quick Start

```bash
# Start local studio on http://127.0.0.1:43240 (with sample studio data)
node src/server/index.ts --seed-sample

# Run 51 unit & integration tests
npm test

# Run real headless Edge/Chrome browser E2E UI verification
npm run e2e

# Build portable release archive + SHA256SUMS.txt and run empty-dir smoke test
npm run package
npm run smoke
```

## License

MIT — see [LICENSE](LICENSE).
