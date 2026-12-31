# RedFox API

The API is a NestJS application organized as public jobs, intake, private staff operations, storage and notifications. It runs behind the web application's same-origin `/api` proxy. The API defaults to `127.0.0.1:3001`. Configuration is supplied by the process environment, not committed to source.

| Variable | Meaning |
| --- | --- |
| `PORT` | API listener port (default 3001). |
| `REDFOX_API_HOST` | Bind address (default 127.0.0.1); use 0.0.0.0 only on a private container network. |
| `REDFOX_WEB_ORIGINS` | Comma-separated exact permitted browser origins. HTTPS is required in production. |
| `REDFOX_DATA_DIR` | Private durable filesystem for SQLite and attachments. Default `data`, relative to API process cwd. |
| `REDFOX_ADMIN_EMAIL`, `REDFOX_ADMIN_PASSWORD` | Bootstrap admin; password must contain at least 12 characters. Required in production. |
| `REDFOX_RECRUITER_EMAIL`, `REDFOX_RECRUITER_PASSWORD` | Optional recruiter account. |
| `REDFOX_PUBLISHER_EMAIL`, `REDFOX_PUBLISHER_PASSWORD` | Optional publisher account. |
| `REDFOX_DEMO_SEED` | Set to 1 for synthetic local postings. Ignored in production. |
| `REDFOX_CLAMSCAN_BIN` | Path to the trusted ClamAV scanner executable. Production uploads fail closed without this setting or when scanning fails. |

Only reviewer roles can open applicant data or resumes; only publisher and admin can edit content or jobs. Sessions are opaque, time-limited and server-side revocable; secure cookies require HTTPS in production. A bootstrap account portably gives one account per role. Multi-seat provisioning, MFA/SSO and approved client contact details should be settled before wider rollout. Store credentials using an external secret manager and use a long unique password per role.

SQLite is intentionally the single-instance storage adapter, not a substitute for a multi-replica database deployment. Run one writer instance on a local persistent disk. Back up the database using SQLite's online backup facilities together with the private resume directory, and restore both from the same preserved point. Do not serve the directory from a web root. Confirm backup/restore and retention with the owner before collecting live candidate data. Real applicant messaging does not happen unless an approved provider is explicitly configured.

`npm test --workspace @redfox/api` runs isolated API HTTP and persistence tests using temporary SQLite and synthetic attachments. Production ClamAV, hosted HTTPS and live third-party services are not exercised by these tests.
