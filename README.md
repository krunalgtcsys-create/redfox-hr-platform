# RedFox HR Platform

RedFox's recruitment website and private operations console share one repository. Employer enquiries and candidate applications are stored separately and routed to the recruitment team. The public job board shows only published, current jobs.

- `apps/web`: Next.js App Router, TypeScript, design tokens and component-layer CSS, public pages, job board, and staff workspace.
- `apps/api`: NestJS modules for jobs, intake, staff authentication/operations, storage, and transactional notifications.
- `docs`: Product scope, runtime configuration and integration boundaries.
- `tests`: Browser acceptance tests, focused accessibility checks, and responsive checks.

## Run a local demo (Node 24.14+)

Install locked dependencies from the root:

```bash
npm ci
```

In terminal 1, start the backend with a new demo data folder. These are synthetic local credentials only:

```bash
REDFOX_DATA_DIR="$(mktemp -d)" \
REDFOX_DEMO_SEED=1 \
REDFOX_ADMIN_EMAIL="demo@example.test" \
REDFOX_ADMIN_PASSWORD="RedFox_Local_Only-2026!" \
npm run dev:api
```

In terminal 2:

```bash
REDFOX_API_ORIGIN=http://127.0.0.1:3001 npm run dev:web
```

Open [the public site](http://localhost:3000) or [staff sign-in](http://localhost:3000/staff). Demo jobs are synthetic examples. Public phone/email and social assets should be approved before launch.

## Verify

```bash
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

The browser runner launches both built apps on localhost with a disposable database. To use an installed Chrome, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to its executable path. No real CVs, vendors, credentials, or messages are needed.

## Hosting expectations

The API uses durable SQLite with WAL and private local file storage. Deploy one API instance attached to durable storage; ephemeral/serverless storage and horizontal scaling are not supported by this storage layer. For larger or multi-instance production use, migrate to PostgreSQL plus private object storage. Keep API and front end behind one HTTPS origin externally, and keep secrets and data out of Git.

Read [runtime setup](docs/runtime.md), [scope](docs/scope.md) and [notification options](docs/notifications.md) before production. A GitHub push does not deploy this application.
Read [expanded modules and activation boundaries](docs/expanded-release.md) for portals, integrations, offers and other day-to-day staff tools.
