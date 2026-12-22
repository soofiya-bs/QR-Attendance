# Phase 2 report: core attendance

22 December 2026

## Built

- Courses, batches and students, with trainers assigned to batches
- Student import from CSV or Excel: template, preview, a problem list by row, all or nothing
- Starting and closing attendance, with a time limit set by the institution
- Projector screen: changing QR code, countdown, live counts, latest names, closed summary
- Student app: activation, camera scanner, result screens, own history, home-screen install
- One phone per student and one student per phone, with a logged reset
- Every refused scan kept with its reason, time, address and browser
- Corrections with a required reason, a "Manual" mark and full history
- Dashboard figures, session list, live feed and live count, updating by themselves
- Guides for administrators, trainers and students

## Verified on this computer

| Check | Result |
|---|---|
| Type check | Clean |
| Rules and API tests | 99 of 99 pass |
| Browser journeys | 8 of 8 pass. One goes from an empty school to a corrected register, scanning a video of the real projector screen. |
| Scan rules | On time, late, expired, forged, wrong phone, shared phone, wrong batch, repeat scan, closing at the same instant |
| 500 students scanning at once | All 500 marked, in 7 to 9 seconds (the brief allows 30) |
| Isolation between institutions | Every new route and table tested. With protection removed from two tables, 4 tests failed as they should. |
| Redis down | Scans are still marked |
| Accessibility (automated, WCAG 2.1 A and AA) | No issues on the screens scanned |
| Known vulnerabilities in packages | 0 |

## Not verified

- **Real phones.** Browsers allow the camera only over https, so this needs a hosted copy. iPhone Safari, Android Chrome and scanning from the back of a real classroom are all untested.
- **The 500-scan test ran inside one computer**, without a network or web server between. A full load test is planned for Phase 6.
- **CI, staging and real email**, as in Phase 1.

## Worth knowing

- **A friend can still relay the code.** Someone in the room can send a live picture to an absent student, who has 15 to 30 seconds to use it on their own phone. Location and network checks in Phase 5 close most of this gap.
- **Clearing browser data counts as a new phone.** The student then needs a reset.
- Dashboard tiles open the session list. Lists of absent students by date arrive with reports in Phase 3.
- Students log in with roll number and password, not email, because many do not have one.
- "Department" is a label on a course, not a separate level.
- The "QR" symbol in the middle of the code is a placeholder until there is an SBS logo.

## Decisions needed

1. **Hosting**, to test on real phones before anyone relies on this.
2. **Product name, domain and SBS logo.**
3. **A GitHub repository**, so CI can run.
