# CreatorDesk — User Guide

## Starting CreatorDesk
```powershell
node src/server/index.ts --port 43240 --seed-sample
```
Open `http://127.0.0.1:43240` in your browser.

## Workflows
1. **Kanban Pipeline & Platform Filter:** Filter projects by YouTube, TikTok, or Instagram and click any card to open its Script Workspace. Choose the stage in the script form, or press **Move on to …** for the next one.
2. **Ideas Backlog:** Click **+ Add Idea** to capture a hook, and **Make a project** to move the idea into `Scripting`. If that project is deleted, the idea returns.
3. **Script & Spoken Duration:** Edit `Hook`, `Body`, `CTA`, and hashtags; word count and spoken time (at 145 words per minute) are updated when you save. Unsaved text is marked and kept while you work elsewhere on the page.
4. **Calendar & CSV Export:** Review upcoming scheduled dates on the right and click **Export CSV** for an Excel-compatible UTF-8 BOM spreadsheet.
5. **Teleprompter:** Click **Teleprompter Mode**. `Space` starts and pauses, `↑`/`↓` change the speed, `M` mirrors, `R` starts over, `Esc` closes. In the body, `[Setup]` names the lines that follow it.
6. **Shots & Checklists:** Add shots to the hook, body or outro and tick them off. Choose a checklist template and press the button beside it; applying it twice adds nothing twice.
7. **Sponsors:** A new deal belongs to the project selected on the board. The totals count every deal beyond the first contact as contracted.
8. **Media Check:** **+ Check Media** reads name and size from a file and compares them with the platform of the selected project.
9. **Backup:** **Backup ZIP** downloads everything. **Restore ZIP** asks whether to merge the backup or to replace the studio.

## Options
`--port <number>` · `--data-dir <folder>` · `--seed-sample` (fills an empty studio)
