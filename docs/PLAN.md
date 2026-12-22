# QR attendance SaaS: build plan

Status: **waiting for approval**. No application code has been written.
Section numbers such as "§6" refer to your brief.

## 1. Changes I recommend to the brief

These affect whether the product works as sold, so please read them first.

| # | Issue | Recommendation |
|---|---|---|
| 1 | **iPhone keeps an installed web app's storage separate from Safari's.** If a student installs the app and then scans with the iPhone camera, the link opens in Safari, which looks like a different phone. | The in-app scanner is the main route. A camera link that opens in an unbound browser says "Open your installed app and scan there"; it is not logged as a wrong-device attempt. |
| 2 | **A web app cannot truly identify a phone.** The prototype trusts an ID kept in browser storage, which can be copied to a friend's phone. | Each phone creates a non-exportable signing key and signs every scan; the server also sets a secure cookie. This stops casual copying, but clearing browser data means an admin reset. Only native apps (Phase 7) give stronger binding. |
| 3 | **First login can be hijacked.** The prototype's default password is the roll number, so a friend can log in first and bind their own phone. | One-time activation codes, or email/phone OTP. Never a guessable default password. |
| 4 | **Rotation does not stop live relaying.** A code works for 15 to 30 seconds, enough to forward over a video call. | Describe it as "strongly discourages proxies", not "impossible". Geofence adds friction, though GPS can be faked too. |
| 5 | **Browsers cannot read the Wi-Fi name.** | The network check compares the campus public IP address. Students on mobile data will fail it, so it stays off by default. |
| 6 | **A whole campus often shares one IP address.** The prototype blocks logins for everyone on it after 8 failures. | Limit mainly by account and device, with a much higher limit per IP. |
| 7 | **Some palette colours fail WCAG AA.** `--muted` #6B7678 measures 4.42:1 on cards, 4.01:1 on the mint background and 2.69:1 on pink. The minimum is 4.5:1. | Darken `--muted` to **#566163** (5.3:1 or better on all neutral surfaces). Use `--ink` for all text on pastel tiles. Error text goes on white or card surfaces only. |
| 8 | **Outfit has no Hindi, Malayalam or Tamil letters.** | Use the matching Noto Sans fonts for those languages. |
| 9 | **Schools mean students under 18.** India's DPDP Act has extra rules on parental consent and tracking of children. | Record guardian consent, keep location and selfies off for minors by default, and have a lawyer confirm before selling to schools. |
| 10 | **A permanent audit log conflicts with the right to deletion.** | Audit entries store IDs, not names. Deleting a person removes their details and leaves an anonymous entry. |

## 2. Architecture

One codebase, deployed as three processes. Separate microservices would add cost without helping at this scale.

```mermaid
flowchart LR
  P[Student PWA] --> LB[HTTPS / load balancer]
  A[Admin and trainer web] --> LB
  S[Projector screen] --> LB
  LB --> W[web: Next.js]
  LB --> API[api: Fastify + SSE]
  API --> PG[(PostgreSQL)]
  API --> R[(Redis)]
  WK[worker: BullMQ] --> PG
  WK --> R
  WK --> S3[(S3 storage)]
  WK --> EXT[Email / SMS / webhooks / payment gateway]
```

- **PostgreSQL holds the truth.** Redis handles queues, rate limits and live updates only. If Redis fails, scans are still recorded and the projector falls back to polling.
- **Live updates use Server-Sent Events.** Traffic only flows from server to screen, and SSE reconnects by itself.

```
apps/web       admin, trainer, student PWA, projector, marketing
apps/api       REST API, OpenAPI, live updates
apps/worker    exports, email, auto-close, webhooks, billing jobs
packages/core  attendance rules as pure, fully tested functions
packages/db    schema, migrations, RLS policies, tenant-scoped access
packages/ui    design tokens and components
```

## 3. Tech stack

| Area | Choice | Why |
|---|---|---|
| Language / runtime | TypeScript, Node 24 LTS | This PC has Node 20, which reached end of life in April 2026. Containers will use 24. |
| API | Fastify | Fast, and generates OpenAPI from the same schemas that validate requests. Lighter than NestJS. |
| Web | Next.js, React, Tailwind 4 | One app for all screens; tokens map to the Tailwind theme. |
| Database | PostgreSQL 18 with Drizzle | Drizzle supports RLS policies and per-transaction settings directly. It is still pre-1.0, so versions are pinned and migrations are plain SQL. |
| Queue / cache | Redis, BullMQ | Delayed jobs, retries, live fan-out. |
| Files | S3-compatible (local emulator in dev) | No provider lock-in. |
| PDF / XLSX | Headless Chromium / ExcelJS | Chromium lays out Indian scripts correctly. |
| Tests | Vitest, Playwright, k6 | Unit and API, browser, load. |

All of these are free to use. Hosting, payments and messaging sit behind adapters.

## 4. Data model

```mermaid
erDiagram
  TENANT ||--o{ BRANCH : has
  TENANT ||--o{ USER : has
  TENANT ||--|| SUBSCRIPTION : has
  PLAN ||--o{ SUBSCRIPTION : defines
  SUBSCRIPTION ||--o{ INVOICE : bills
  BRANCH ||--o{ DEPARTMENT : "may have"
  BRANCH ||--o{ COURSE : offers
  DEPARTMENT |o--o{ COURSE : groups
  COURSE ||--o{ BATCH : runs
  USER ||--o{ ROLE_ASSIGNMENT : "holds, optionally per branch"
  USER ||--o| STUDENT : "may be"
  BATCH ||--o{ BATCH_TRAINER : has
  USER ||--o{ BATCH_TRAINER : teaches
  STUDENT ||--o{ ENROLMENT : has
  BATCH ||--o{ ENROLMENT : has
  STUDENT ||--o{ DEVICE_BINDING : "one active"
  BATCH ||--o{ ATTENDANCE_SESSION : holds
  ATTENDANCE_SESSION ||--o{ SESSION_ROSTER : "frozen at start"
  STUDENT ||--o{ SESSION_ROSTER : "expected in"
  ATTENDANCE_SESSION ||--o{ ATTENDANCE_RECORD : has
  STUDENT ||--o{ ATTENDANCE_RECORD : has
  ATTENDANCE_RECORD ||--o{ ATTENDANCE_CHANGE : "every edit"
  ATTENDANCE_SESSION |o--o{ SCAN_ATTEMPT : "every rejection"
  TENANT ||--o{ AUDIT_LOG : has
  TENANT ||--o{ EXPORT_JOB : has
  TENANT ||--o{ API_KEY : has
  TENANT ||--o{ WEBHOOK_ENDPOINT : has
```

- **The expected student list is frozen when a session starts.** In the prototype, moving a student to another batch changes past registers. Here it cannot.
- **Absent is calculated:** on the list, session closed, no record. No job has to succeed for a register to be right.
- **The database enforces uniqueness:** one record per student per session, one active device per student, one active student per device. The last two apply within an institution.
- **Accounts belong to one institution.** Someone working at two has two logins, which keeps isolation simple.

## 5. Tenant isolation

1. The subdomain identifies the institution, and the login must belong to it.
2. Every request runs in a transaction with the tenant ID set. RLS filters every row, and with no tenant set, nothing is returned.
3. The application's database user cannot bypass RLS and does not own the tables.
4. Links between tables include `tenant_id`, so a record cannot point at another institution's data.
5. Files, cache keys, live channels and jobs all carry the tenant ID and check it again.
6. SBS staff use a separate login and database role. Support access needs tenant consent, expires, and is logged.
7. CI tries to reach tenant B as tenant A on every endpoint, and fails if a new table lacks an RLS policy.

## 6. How a scan is decided

1. Logged in, with an active student account
2. Signature valid (HMAC with the tenant's secret, constant-time comparison)
3. Phone matches the bound device
4. Session exists in this tenant
5. Already marked: show "Already marked" and stop
6. Session still open, otherwise **Late** with the closing time
7. Student is on the session's list
8. Code is from the current or previous window, otherwise **Expired**
9. This phone has not marked someone else in this session
10. Geofence and network check, if turned on
11. Save the record

- **One clock:** the database's. What counts is when the scan reaches the server.
- **Closing is exact.** Saving re-checks the closing time in the same transaction, so a late background job cannot let anyone in.
- **Load:** 500 scans in 30 seconds averages 17 per second. The test will also send all 500 within 2 seconds, since students scan together.

## 7. Billing

- **Flat monthly or annual tiers, with student limits.** Easier to sell and invoice than a per-student bill that changes monthly. Enterprise is custom.
- **Our database decides what a tenant can use.** Gateway events are verified, processed once, and reconciled daily.
- **Plans, limits and features are data**, edited in the super-admin panel.
- **"Active student"** means enrolled in at least one active batch.
- **At 100% of the limit,** new students are blocked. Attendance for existing students never stops.
- **Failed payment:** reminders, grace period, then read-only with exports still working. Data is never deleted for non-payment; only cancellation starts the retention countdown.

## 8. Roadmap

Times are my own working time, including tests, and are rough. Your reviews and outside waits come on top.

| Phase | You can try at the end | My time | Needed from you |
|---|---|---|---|
| 1. Foundation | Sign up an institution, verify by email (local inbox), add a branch, manage roles, view the component library | 2–3 h | Docker Desktop running |
| 2. Core attendance | Import students, start a session, scan with a real phone, see it live on the projector | 2–4 h | Staging host, two or more phones (Android and iPhone) |
| 3. Records and data | Registers, reports, every export format, full ZIP, dashboards | 1.5–3 h | Email provider |
| 4. Subscription | Trial, upgrade, invoice, failed payment, super-admin panel, all in gateway test mode | 2–3 h | Gateway account, GST details |
| 5. Enterprise | API keys, webhooks, SSO/SAML, geofence, white-label | 2.5–4 h | Google/Microsoft app registrations, SMS/WhatsApp provider |
| 6. Hardening | Load results, restore drill, accessibility report, guides, marketing site | 2–4 h | Legal text, independent security test |
| 7. Later | Native apps, parent portal, leave, timetable, integrations | Planned separately | App store accounts |

**Total for phases 1–6: about 12–21 hours of my working time.** Account approvals, legal review and an outside security test will probably set the launch date.

Three ordering changes:
- Onboarding stops at "add branch" in Phase 1. Importing students and first attendance join it in Phase 2, when they exist.
- Phase 2 leaves a slot for geofence and network checks; Phase 5 fills it.
- Phase 1 finishes locally if no host is chosen yet. Staging is then required for Phase 2, because phone cameras need HTTPS.

## 9. Decisions for you

**Before Phase 1**
1. Approve this plan, including the changes in section 1.

**Before Phase 2**
2. **Hosting.** I suggest AWS Mumbai: data stays in India, with managed PostgreSQL and point-in-time recovery. It costs money, so I will bring a priced comparison before you choose.
3. **Product name and domain.** Until then I will use "SBS Attendance" and `*.localhost`.

**Before Phase 4**
4. **Payment gateway.** I suggest Razorpay first if your first customers are in India.
5. **Prices** for each plan.

**Assumed unless you object:** students log in with institution code, roll number and password; the trial is 14 days; data is kept 90 days after cancellation.
