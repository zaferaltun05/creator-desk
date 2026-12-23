# CreatorDesk — Known Limitations

- **No publishing:** CreatorDesk does not connect to YouTube, TikTok or Instagram, on purpose.
- **Media check:** only width and height are compared with the platform. Length, codec and loudness are not read. The file itself is neither copied nor changed.
- **Platform sizes** are fixed in the program and may change on the platforms.
- **Teleprompter** scrolls at an even speed computed from the number of words; it does not listen to the speaker.
- **Money:** no exchange rates and no taxes; totals stand side by side for each currency. A deal can be deleted and its state changed in the page, but its other fields cannot be edited there.
- **Calendar:** `.ics` is a file, not a live subscription. Import it again after changes.
- **Text templates** are stored and backed up, but the page has no view for them.
- **One window at a time:** two open windows do not update each other.
- **Backup** up to 64 MB, without encryption. The JSON backup exists only as `/api/backup.json`, not as a button.
- **Sample data** is in English.
