# RedFox distribution and Sheets integrations

Open **Staff → Integrations** (`/staff/integrations`). An administrator can configure attribution codes and feeds. Recruiters can approve/reject pending attribution; publishers can read configured feeds.

## A3: Google Sheets mirror

The application database stays authoritative. The mirror receives only the submission reference, record type, status and two timestamps. It never receives names, email, phone, job notes, referral tokens or CV links. Sheet users should still be limited to approved staff.

1. Create a dedicated spreadsheet owned by the client. Enable Google Sheets API and provision a narrowly scoped Google service account. Share **only this spreadsheet** with the service account as an Editor.
2. Configure the backend secret store with `REDFOX_ENABLE_SHEETS=1`, `REDFOX_SHEETS_ID` (spreadsheet ID), `REDFOX_SHEETS_SERVICE_EMAIL` and `REDFOX_SHEETS_PRIVATE_KEY` (PEM; can contain literal escaped newlines). Never put these values in client-side env variables, Git or logs.
3. Trigger **Reconcile now**, or opt in to the periodic worker with `REDFOX_SHEETS_AUTO=1`. Start with automatic sync disabled to verify account and spreadsheet selection.
4. The adapter manages two exclusive, fixed-ID tabs (RedFox Employer Leads and RedFox Candidates). Do not edit their first five columns manually or precreate tabs with those titles. A tab-ID or name mismatch blocks the sync rather than modifying an existing user-owned tab. Reconciliation replaces the exact rows, removes stale values without deleting tabs, and does not append duplicates. It stops rather than silently truncating at 5,000 records per tab.
5. Status, last successful sync, safe failure code and counts are visible in the admin screen. Automatic attempts back off on transient API failure. Credentials must be approved and provisioned before any live reconciliation.

Provider docs: [Google service accounts](https://developers.google.com/identity/protocols/oauth2/service-account), [Sheets batch updates](https://developers.google.com/workspace/sheets/api/guides/batchupdate).

## C8: partner feeds and attribution

- An administrator creates an enabled partner and explicitly selects current published job listings. No feed is available until an HTTPS `REDFOX_PUBLIC_ORIGIN` is configured. The network URL is `/api/feeds/jobs/<partner>.xml`; disable the partner to withdraw the feed. Listings disappear after closing/expiry, and demo jobs are never eligible. Share the public feed only with an approved ingestion partner; no third-party posting or automatic send occurs. This is generic XML, not a claim of approval for a named external job board.
- A referral link `/refer/<code>` activates a first-party attribution cookie only for registered active codes. New submissions then carry a pending source record. Recruiters review attribution before it can count as an attributed source. Duplicate applications keep their original attribution; this is not a candidate authentication mechanism. Links disclose no candidate contact details. A seven-day first-party cookie is set for the approved code; disclose its use in the deployed privacy notice before enabling referrals.
