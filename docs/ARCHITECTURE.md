# CreatorDesk Architecture (v1.1.0)

## High-Level Layers

CreatorDesk is a zero-dependency, local-first TypeScript / Node.js 24+ studio backed by Node's built-in `node:sqlite` (WAL mode) and a hardened `127.0.0.1` HTTP server.

| Layer | File(s) | Responsibility |
|---|---|---|
| **Core Data & Business Logic** | `src/core/store.ts` | SQLite WAL persistence for `projects`, `ideas`, `templates`, `media_assets`, `shots`, `sponsors`, and `checklist_items`; platform spec validation; finance KPI aggregation; atomic transaction snapshot import/export. |
| **Teleprompter Engine** | `src/core/teleprompter.ts` | Splits Hook, `[Section]` Body paragraphs, and CTA into timed cue blocks with cumulative timestamps, WPM clamping (`80..260`), and scroll velocity math. |
| **iCalendar Exporter** | `src/core/icsExporter.ts` | Standards-compliant RFC 5545 `.ics` generator with CRLF endings, escaping (`,`, `;`, `\`, `\n`), 75-octet UTF-8 line folding, leap-year date rollover, and sponsor due dates. |
| **Verified ZIP Backup/Restore** | `src/core/backup.ts` | Zero-dependency Deflate ZIP writer/reader with CRC-32 verification, `SHA256SUMS.txt` tamper detection, Zip Slip path blocking, and uncompressed size (zip bomb) limits. |
| **Hardened Local HTTP Server** | `src/server/httpServer.ts`, `src/server/index.ts` | Loopback-only (`127.0.0.1`), Host allowlist (`403`), Origin CSRF guard (`403`), `application/json` enforcement (`415`), 6 MB payload cap (`413`), decoded static path traversal containment (`400`/`404`). |
| **Editorial Storyboard UI** | `src/web/` (`index.html`, `styles.css`, `app.js`, `locales/en.json`, `locales/tr.json`) | Kanban board, Script/Shot-List/Checklist studio, Sponsorship & Revenue panel, full-screen Teleprompter overlay (`requestAnimationFrame` scroll + keyboard shortcuts + mirror mode), EN/TR 100% key parity, Light/Dark themes. |

## Security & Privacy Guarantees
- **100% Local & Offline:** No cloud sync, no social-media OAuth tokens, no telemetry.
- **SQLite Foreign-Key Cascades:** Deleting a project cleanly removes child `media_assets`, `shots`, and `checklist_items`.
- **Backup Integrity:** Every `.zip` backup embeds `SHA256SUMS.txt` and is validated before touching SQLite; restore executes inside an atomic `BEGIN TRANSACTION` / `COMMIT` / `ROLLBACK` block.
