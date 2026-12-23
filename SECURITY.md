# Security Policy

- CreatorDesk binds strictly to `127.0.0.1` (loopback only) with zero external network calls or social media OAuth logins.
- Mutating endpoints enforce `Host` (`127.0.0.1`/`localhost`), `Origin` matching (`403`), and `Content-Type: application/json` (`415`).
- Static file serving enforces strict root-directory containment.
