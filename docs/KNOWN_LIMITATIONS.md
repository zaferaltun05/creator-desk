# CreatorDesk — Known Limitations

- **Zero Social Media APIs (By Design):** CreatorDesk intentionally does not connect to YouTube, TikTok, or Instagram APIs and never auto-publishes or scrapes live account analytics.
- **No Automated Video Transcoding / `ffprobe`:** v1.0.0 validates media dimensions and aspect ratios against platform specs locally; binary video frame extraction via optional `ffprobe` is planned for v1.1.0.
- **Batch Filesystem Renamer:** Planned for v1.1.0; v1.0.0 focuses on SQLite Kanban/calendar planning, idea promotion, script timing, media spec checking, and CSV reporting.
