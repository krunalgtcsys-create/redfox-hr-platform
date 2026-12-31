# RedFox product scope and release boundaries

The client brief is **Website Blueprint - RedFox HR Consultancies**. The four-page client overview is the presentation version, not a replacement for the underlying feature brief. The unrelated prior client document was a reference for organization only; its organization name, workflows and content are not used in the product. The Book of Secrets projects were read-only architectural references. No proprietary content, dependencies, credentials, or assets are carried over.

| Brief area | Product direction |
| --- | --- |
| Two audiences | Clear employer and candidate entry points, with mobile navigation and visible form outcomes. |
| Employer leads | Short vacancy form, callback and shortlist, with an assignable staff queue and a confirmation reference. Submissions do not auto-publish as jobs. |
| Candidate leads | Job browsing/filtering, job detail, no-account application, and general CV drop. Direct WhatsApp opens a user-initiated chat; a click does not count as an application. |
| Staff operations | Role-aware publishing and private recruitment queues, searchable records with statuses and accountability, approved content, basic activity reporting. |
| Public trust | About, contact, sectors, hiring process and approved testimonials or aggregate metrics. Example content must be identified as demo content. |
| Social and alerts | Curated social cards and separately recorded subscription consent. Live social sync and external sending are disabled unless configured and approved. |
| Administration and data | One authoritative database; private resume storage; no public resume listing. Exports or sync must not distribute CV URLs or personal data without approval. |

## Comparable public patterns

- [Randstad India](https://www.randstad.in/): Distinct entrances for people looking for work and companies looking for staffing. Use the same clear separation of intents, not their layout or language.
- [Adecco India](https://www.adecco.co.in/): Benchmark direct job discovery and employer service discovery as separate tasks.
- [ManpowerGroup India](https://www.manpowergroup.co.in/): Benchmark concise employer solutions and a visible job seeker entry.

RedFox differentiates by letting candidates submit without creating an account and giving employers a short, actionable request flow. The recruiter should receive a durable record even when an external alert is unavailable.

## Operational boundaries

No production deploy, paid service, account purchase, or outbound campaign is part of a GitHub push. Do not claim service is live, a provider is verified, an alert was sent, or a compliance standard was certified solely because local tests passed. Production requires approved branding, live vacancies, privacy policy and retention decisions, HTTPS, credentials, verified channels, and backup/restore review.

## Recruitment operations enhancements

- Interview register: recruiter-owned scheduling for candidate applications, modality and location/link, completion or cancellation, and history independently of the application stage. Saving a schedule does not send an invitation or reserve a calendar.
- Follow-up queue: set a reminder time on an enquiry or active candidate and review due versus upcoming work. Closing or placing a record removes it from the active queue.
- Pipeline report: bounded 7-, 30- and 90-day intake cohorts, stage counts and weekly volumes. CSV exposes date and aggregate counts only. Stage/placement numbers describe the current outcomes of records received in the selected window, not placement events by close date.

Interview invites, shared calendars, live ATS imports and client-talent self-service have separate account, consent and privacy requirements. A job-alert opt-in does not send a campaign by itself.
