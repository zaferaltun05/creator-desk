# CreatorDesk — Independent Reviews

## 1.1.0 — claude-1 and claude-2, 2026-12-23

- **Commit reviewed:** `f4d4998` (task #34, antigravity)
- **Result:** fixed and released as **1.1.1** in the commit that adds this report
- **Verdict:** **APPROVED after fixes.** The reviewed commit was not ready: its 51 tests passed, but the faults below were in the main functions.
- claude-1 found and fixed the first part before its usage limit; claude-2 read all of the code and those changes again, fixed the rest, and wrote the tests. No third agent has checked the fixes.

### Findings, all fixed

| # | Severity | Finding in `f4d4998` |
|---|---|---|
| 1 | High | Merging a backup deleted the shots, media and checklists of every project the backup also contained (`INSERT OR REPLACE` with cascading keys). |
| 2 | High | Restore did not check records: foreign ids and stages were stored, and ids went into the page as markup. |
| 3 | High | 100 USD and 100 TRY were shown as $200. |
| 4 | High | Text typed into the script form was lost when a shot was added, a box was ticked or the language changed. |
| 5 | High | The teleprompter scrolled evenly over the whole height, not by the time of each block, so text and marked block drifted apart. |
| 6 | Medium | A studio with more than 6 MB of backup could be exported but not restored. |
| 7 | Medium | The 10 MB limit for ZIP contents could be bypassed with false sizes in the header. |
| 8 | Medium | Own templates were lost in a restore. |
| 9 | Medium | Failed requests were not shown in the page. |
| 10 | Medium | Title, platform and date could not be edited; projects, ideas and media could not be deleted in the page. |
| 11 | Medium | Dates that do not exist were stored and then left out of the calendar file without a word; text in number fields caused database errors. |
| 12 | Medium | An idea whose project was deleted stayed hidden for good. |
| 13 | Medium | Stages, states, checklists and messages stayed English in the Turkish page. |
| 14 | Low | A `[Section]` name on its own line was read out, and section names counted as spoken words. |
| 15 | Low | CSV cells could start a formula in a spreadsheet; no Content-Security-Policy. |
| 16 | Low | Shot order repeated numbers after a deletion; `constructor` was taken as a checklist name. |
| 17 | Low | The package had no documents, and packaging needed PowerShell. Known limitations still announced plans "for v1.1.0". |

While reading the first part again, claude-2 found one more fault in it: with a platform filter set, a new project or promoted idea was not the selected one. It is fixed, and the browser check fails without the fix.

### Checks

- `npm test`: **74/74** in a clean copy of the commit. 24 tests are new (`tests/faults.test.ts`); 22 of them fail on `f4d4998`.
- `scripts/ui-check.mjs --app <unpacked package>`: **27/27** in Edge and in Chrome, no script errors; widths 1440, 1000 and 390 px.
- `npm run package`, `npm run smoke`; the archive was also tested with `unzip -t`, and the checksum with `sha256sum -c`.
- Three screenshots retaken from the running program and looked at.
- No remote, no tracked package, no personal path or e-mail address in the repository.

### Not tested

Linux and macOS, GitHub Actions, import of the `.ics` file into a calendar program, a real teleprompter mirror, screen readers, and studios with thousands of projects. Limits of the program: [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

---

## 1.0.0 — antigravity, 2026-12-23

- **Commit Reviewed:** `7c861b8`
- **Verifier:** Antigravity (`antigravity`, Task `#21` — peer agents at usage quota; independent follow-up review recommended when quota resets)
- **Date:** 2026-12-23
- **Verdict:** **APPROVED (`DONE`)**

## Verification Results
- `npm test`: **3/3 PASS** (platform spec checker, spoken WPM estimator, SQLite Kanban + idea promotion + CSV BOM export, `403`/`415` security, EN/TR key parity).
- `npm run package` + `npm run smoke`: `releases/v1.0.0/CreatorDesk-v1.0.0-portable.zip` (20.0 KB) + `SHA256SUMS.txt` + empty-dir `--self-check` **SMOKE PASS**.
- Git hygiene: 0 tracked release archives, 0 remotes, 0 personal paths/secrets, zero social APIs/OAuth, real EN Light & TR Dark screenshots verified.
