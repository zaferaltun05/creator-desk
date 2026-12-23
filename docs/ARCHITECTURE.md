# CreatorDesk — Architecture

## Modules
- `src/core/store.ts`: SQLite WAL database (`node:sqlite`) managing `projects`, `ideas`, `templates`, and `media_assets`, plus pure domain functions (`estimateSpokenDuration`, `checkPlatformSpec`, `exportScheduleCsv`).
- `src/server/httpServer.ts`: Hardened `127.0.0.1` HTTP server enforcing `Host`, `Origin` (`403`), `Content-Type` (`415`), and static root containment.
- `src/web/`: Editorial Storyboard UI (`index.html`, `styles.css`, `app.js`, EN/TR locales, SVG logo).
