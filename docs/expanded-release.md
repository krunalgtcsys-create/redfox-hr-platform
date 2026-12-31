# Expanded RedFox release

These changes implement the product selections A3, A5 and C1–C10 as trackable workflows in the same repository. A feature can be available in its local/internal workflow while a vendor connection remains disabled. The private demo is not production.

| Selection | Entry point | Usage and boundaries |
| --- | --- | --- |
| A3 Sheets mirror | Staff → Recruitment tools → Integrations | RedFox database remains authoritative. Use two managed Sheets tabs containing only approved operational metadata. Team must choose and authorize a target spreadsheet; a generic CRM connection is not implied. |
| A5 Public metrics | Staff → Recruitment tools → Recruitment insights | Disabled until an admin approves. Confirmed joins come from placement records. Only allowlisted skill/city groups of at least three distinct people are shown. |
| C1 Employer portal | Staff → Portal access and shortlists, then public portal sign-in | Staff issues a revocable case-specific access key and decides what information a client receives. Feedback remains linked to the correct case. |
| C2 Candidate portal | Public portal with staff-issued case access | Candidates can see case progress and manage supported account details, CV and saved jobs. The main public application flow does not require a login. |
| C3 Scheduling | Staff schedules or releases slots, candidate portal handles responses and booking | Staff-controlled availability. Calendar file export does not reserve third-party availability. Use Google API sync only with an approved connection. |
| C4 Talent CRM | Staff → Talent CRM and scorecards | Recruiter-owned skills, tags, availability, screening status, talent pools, CSV intake and reviewed merge operations. |
| C5 Screening | Talent workspace / job application | Job-specific questions and reviewer scorecards. Humans decide; no automatic ranking or hiring outcome. |
| C6 Offers & placements | Staff → Offers, placements and billing | Draft offers, admin approval, acceptance and joining records, placement history and replacement workflow. |
| C7 Advanced analytics | Staff → Recruitment insights | Accepted sources only, current outcomes in application cohorts, measured stage speed and due workload. Older records with no timed audit event are not included in duration calculations. |
| C8 Referrals & feeds | Staff → Integrations | Review attributable referrals and publish only eligible open jobs using enabled feeds. No external marketplace listings are posted automatically. |
| C9 Resume, assessments and checks | Staff → Assessments and verification | Local extraction where supported, manual review and consent-gated provider handoff when configured. No automated screening outcome. |
| C10 Commercial operations | Staff → Offers, placements and billing | Agreements, renewals, fees in INR, and bookkeeping invoice records. No collection, tax filing or provider payouts. |

For approved vendors, use an authorized test account first. Keep provider tokens out of Git. Do not expose demo metrics, case keys or referral data to public analytics. Data and authorization must be reviewed before any production launch.

### Calendar connection

Set `REDFOX_GOOGLE_CALENDAR_ENABLED=1` only with an authorized recruiter calendar and the server-side `REDFOX_GOOGLE_CALENDAR_ID`, `REDFOX_GOOGLE_CLIENT_ID`, `REDFOX_GOOGLE_CLIENT_SECRET` and `REDFOX_GOOGLE_REFRESH_TOKEN`. The internal availability calendar and candidate .ics download work without Google. The .ics includes a local one-hour reminder. Staff can explicitly sync a booking to the configured Google calendar; event IDs are stable and no attendee invitations, candidate details or private notes are sent. This is not two-way Google availability sync, and it does not send SMS/email reminders.

### Before enabling external workflows

- [Sheets and partner feeds](redfox-integrations.md) describes the chosen metadata-only Sheet implementation, reconciliation behavior and feed review. A generic CRM connector is not configured or assumed.
- [Verification provider](redfox-verification.md) describes the one-use consent flow, local PDF parsing and broker protocol. The broker request carries only a case reference and check type. Checks are never treated as completed merely because the broker accepted the request.
- Offer acceptance, placement joining, replacement and payment status are records entered by authorized staff. No legal/tax filing, automated collection or digital signing provider is activated by this release.
