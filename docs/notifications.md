# Notification setup

Email uses a durable outbox. Saving an enquiry or application never waits on an email provider. By default the worker is off, and the site should say it displays an on-screen reference rather than claiming delivery.

For authorized email only:

1. Verify the RedFox sending domain in [Resend](https://resend.com/docs/api-reference/emails/send-email) and approve the receiving team mailbox.
2. Set `REDFOX_ENABLE_EMAIL=1`, `REDFOX_RESEND_KEY`, `REDFOX_EMAIL_FROM`, and `REDFOX_TEAM_EMAIL` on the API server. Never use a frontend/public environment variable for a vendor key.
3. Enable `REDFOX_EMAIL_CONFIRMATIONS=1` only after approving transactional applicant confirmations and reviewing notice wording. They go only to valid addresses voluntarily supplied with the enquiry. Alert subscriptions are not sent a confirmation by this worker.
4. Before enabling on an existing database, review queued demo or historical events and decide which should be processed. Use a new test database for sandbox verification. Never point a test runner at a production database.
5. The worker distinguishes provider acceptance from delivery. Transient failures use bounded retries with an idempotency key; permanent failures surface for staff attention. It sends only a reference and short generic message, not resumes, links to stored files, phone numbers or recruiter notes.

Click-to-chat uses RedFox’s approved WhatsApp number, not a third-party API. Automated WhatsApp, live Instagram sync and external CRM/sheet mirroring are separate integrations awaiting client account ownership, consent, approved configuration and verification. No credentials, billing plans, or production messages are provisioned here.
