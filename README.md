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

## Key Features

- **Full-Screen Teleprompter:** Turns hook, body and call to action into timed blocks; `[Section]` in the body names a block. Speed (`80–260` words per minute), font size (`28–64px`), mirror mode for beam-splitter glass, elapsed and total time, and keys (`Space`, `↑`/`↓`, `M`, `R`, `Esc`). The words that are due stay at the reading line, also after a change of speed.
- **Shot-List & B-Roll Checklist:** Attach `A-Roll`, `B-Roll`, `Screen`, `Audio`, and `Overlay` shots directly to script sections with camera notes, durations, and completion progress.
- **Sponsorships & Revenue:** Deals from first contact to payment, with fees, expenses and due dates. Totals are kept for each currency; different currencies are never added up.
- **Publish Checklist Templates:** One-click launch checklists (`YouTube 16:9 Launch`, `Short-Form Vertical`, `Sponsored Video QC`).
- **Kanban Pipeline & Content Calendar:** 6-stage pipeline (`Idea` -> `Scripting` -> `Filming` -> `Editing` -> `Ready` -> `Published`), platform filters, ideas backlog promotion, and local media resolution/aspect-ratio spec checker.
- **Calendar File & Backup:** Exports dated projects and sponsor deadlines as `.ics`, the schedule as CSV, and the whole studio as a ZIP with a SHA-256 checksum. A restore replaces the studio or merges into it, and is refused as a whole if any record is damaged.
- **Zero Dependencies & Local:** Runs on Node.js 24+ alone, on `127.0.0.1`, with Host and Origin checks. No account, no social media connection. English and Turkish, light and dark theme.

## Quick Start

**Download:** the portable ZIP and its `SHA256SUMS.txt` are on the [releases page](https://github.com/zaferaltun05/creator-desk/releases/latest). Unpack it and run `node src/server/index.ts` in that folder. Node.js 24 or newer is needed, and nothing else.

```bash
# Start local studio on http://127.0.0.1:43240 (with sample studio data)
node src/server/index.ts --seed-sample

# Run the 74 unit and integration tests
npm test

# Run real headless Edge/Chrome browser E2E UI verification
npm run e2e

# Build the portable archive + SHA256SUMS.txt and run empty-dir smoke test
npm run package
npm run smoke
```

Your data is stored in the `data` folder next to the program; `--data-dir <folder>` selects another one.

## Limits

Nothing is published or uploaded, and videos are not converted. See [Known Limitations](docs/KNOWN_LIMITATIONS.md).

## How it was made

CreatorDesk was developed with AI coding agents (Claude Code and Antigravity) under human direction. The review notes are in [docs/REVIEW.md](docs/REVIEW.md).

## License

MIT — see [LICENSE](LICENSE).
