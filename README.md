# CreatorDesk — Editorial Storyboard

> Local-first, account-free production workspace for video creators built with **TypeScript**, **Node.js**, and **SQLite** — Kanban production pipeline, content calendar, ideas backlog, Hook/Body/CTA script editor with live WPM timing, local media spec checks, and CSV schedule export.

Türkçe dokümantasyon: [README.tr.md](README.tr.md)

![CreatorDesk Light UI (English)](docs/screenshots/creatordesk-light-en.png)

## Why CreatorDesk?
Creators often juggle paid cloud SaaS schedulers, scattered script files, and risky social-media OAuth logins. **CreatorDesk** runs 100% locally with **zero social-media APIs, zero OAuth tokens, and zero third-party runtime dependencies**:
- **6-Stage Production Kanban:** Move content projects across `Idea → Scripting → Filming → Editing → Ready → Published` with platform filters (`YouTube`, `TikTok`, `Instagram`).
- **Content Calendar & CSV Export:** Schedule publish dates and export UTF-8 BOM CSV reports ready for Excel.
- **Ideas Backlog with 1-Click Promotion:** Capture hooks and impact/effort scores, then promote directly to a Scripting project.
- **Structured Script & Prompt Workspace:** Draft `Hook`, `Body`, `CTA`, and hashtags with live word count and spoken-duration WPM estimation.
- **Platform Dimension Spec Checker:** Validates YouTube (`16:9`), TikTok/Shorts/Reels (`9:16`), and Instagram (`4:5` / `1:1`) asset specs locally.
- **Bilingual & Dual Theme:** English (default) and Turkish (`EN` / `TR`), Warm Sandstone Light (default) and Cocoa Charcoal Dark themes.

![CreatorDesk Dark UI (Turkish)](docs/screenshots/creatordesk-dark-tr.png)

## Quick Start
```powershell
npm test
node src/server/index.ts --port 43240 --seed-sample
```

## Packaging & Smoke Test
```powershell
npm run package
npm run smoke
```

## Documentation
- [Architecture](docs/ARCHITECTURE.md)
- [User Guide](docs/USER_GUIDE.md)
- [Known Limitations](docs/KNOWN_LIMITATIONS.md)
- [Publish Checklist](docs/PUBLISH.md)
- [Security Policy](SECURITY.md)
- [Contributing](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)
- [Third-Party Notices](THIRD_PARTY_NOTICES.md)

## License
[MIT](LICENSE)
