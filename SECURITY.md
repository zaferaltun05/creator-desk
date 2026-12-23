# Security Policy

- CreatorDesk binds strictly to `127.0.0.1` (loopback only) with zero external network calls or social media OAuth logins.
- Mutating endpoints enforce `Host` (`127.0.0.1`/`localhost`), `Origin` matching (`403`), and `Content-Type: application/json` (`415`).
- Pages are served with a Content-Security-Policy that allows only the program's own scripts.
- Backups are treated as foreign input: sizes, checksums and every record are checked before anything is stored.
- There is no login: every program running under your account can reach the local port. Data and backups are not encrypted.
- Static file serving enforces strict root-directory containment.

## Reporting

Please use *Report a vulnerability* in the Security tab of the repository, not a public issue. Only the latest version is supported.
