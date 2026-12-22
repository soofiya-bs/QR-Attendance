# Phase 1 report: foundation

22 December 2026

## Built

- Institution sign-up on its own web address, email confirmation, 14-day trial start, password reset and change
- Tenant isolation enforced by PostgreSQL, plus checks in the API
- Owner, admin, branch admin and trainer roles, limited by branch where it applies
- Branches, team invitations, settings, audit log, search (Ctrl K)
- Design tokens, component library page, and the app shell for desktop, tablet and phone
- One-command start, CI definition, API documentation

## Verified on this computer

| Check | Result |
|---|---|
| Type check | Clean |
| Rules and API tests | 52 of 52 pass |
| Browser journeys | 5 of 5 pass: sign-up to invitation, login and reset, settings and search, phone, public pages |
| Accessibility (automated, WCAG 2.1 A and AA) | No issues on the pages scanned |
| Isolation tests catch a leak | Yes. With protection removed from one table in the test database, 5 tests failed. |
| Rate limiting with Redis down | Still limits |
| Known vulnerabilities in packages | 0 |

## Not verified

- **CI has never run.** The project is not on GitHub yet.
- **Staging does not exist.** It needs your hosting decision.
- **Real email delivery.** Messages go to a local inbox only.
- **Browsers other than Chromium**, real phones, and screen readers used by a person.
- **Load.** Planned for Phase 6.

## Different from the brief

- Onboarding ends at branches and team, as planned. Importing students and first attendance join it in Phase 2.
- The live feed shows real activity but updates on refresh. Live streaming arrives with sessions in Phase 2.
- Sections that are not built say so. Dashboard attendance tiles show 0 until sessions exist.
- `--danger` was darkened slightly to #B92F26, as `--muted` was, to meet AA contrast.
- "Trainers" is called "Trainers & staff" because it also holds administrators.
- Two-factor login moves to Phase 5 with single sign-on, and SBS staff login to Phase 4 with its panel.
- Terms and privacy consent is not collected at sign-up yet, because the legal text does not exist. It must be added before real customers sign up.
- A few form error messages come from the server in English only.

## Decisions needed

1. **Hosting**, before Phase 2 can be tested on real phones.
2. **Product name and domain.**
3. **A GitHub repository**, so CI can run.
