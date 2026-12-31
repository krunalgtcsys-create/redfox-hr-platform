# Runtime configuration

| Variable | Purpose |
| --- | --- |
| `PORT` | API listen port; defaults to 3001. |
| `REDFOX_API_HOST` | API bind; defaults to 127.0.0.1. |
| `REDFOX_API_ORIGIN` | Next.js server's private API origin. Set for server data fetches and the same-origin proxy. |
| `REDFOX_PUBLIC_ORIGIN` | Set the final public HTTPS URL to publish robots/sitemap links. Without it, crawlers are discouraged in demo/staging. |
| `REDFOX_WEB_ORIGINS` | Comma-separated exact browser origins accepted for mutations. Use HTTPS in production. |
| `REDFOX_DATA_DIR` | Private, persistent API database and upload directory, never under the web root. |
| `REDFOX_ADMIN_EMAIL` / `REDFOX_ADMIN_PASSWORD` | Staff administrator. Set a strong unique password in the server environment. |
| `REDFOX_RECRUITER_EMAIL` / `REDFOX_RECRUITER_PASSWORD` | Optional recruiter account. |
| `REDFOX_PUBLISHER_EMAIL` / `REDFOX_PUBLISHER_PASSWORD` | Optional content publisher account. |
| `REDFOX_DEMO_SEED` | Synthetic job data for local demos only; do not enable on production. |
| `REDFOX_CLAMSCAN_BIN` | Production resume scanner executable. Install and update the scanner; failed scans must not expose files. |
| `REDFOX_ENABLE_EMAIL` and provider settings | Explicit opt-in transactional email; otherwise remain disabled. See [notification options](notifications.md). |

Before taking real applications, configure HTTPS, restrict who can administer hosting and recruiter accounts, enable private backups, and rehearse restore with storage and database together. Configure a scanner with current signatures, approved privacy wording and handling for consent withdrawal and deletion requests. No campaign or background outreach should be enabled merely to test the system.

IP-based limits in the API support development and direct deployment. For a reverse proxy, apply per-IP throttles at the edge using the actual source address; never trust arbitrary forwarded addresses. Budget for uploads and separate storage from publicly served assets. Do not log credentials, CV contents, or private queue responses.
