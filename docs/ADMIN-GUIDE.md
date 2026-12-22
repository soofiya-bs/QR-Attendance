# Administrator guide

## Set up

1. **Open your institution.** Sign up, then open the link in the confirmation email. Your 14-day trial starts when you confirm. Your team logs in at your own web address, shown on the dashboard.
2. **Add branches.** Admin → Branches → Add branch.
3. **Import students.** People → Import. Download the template, fill in one row per student and batch, and choose the file (CSV or .xlsx, up to 5,000 rows). You see what will be created before anything is saved. If any row has a problem, nothing is saved and each problem is listed with its row number. Courses and batches that do not exist yet are created. Branches must exist already.
4. **Hand out activation codes.** They appear once, straight after the import. Download them and give each student only their own code. Lost the list? People → Batches → ⋯ → New activation codes.
5. **Invite your team.** People → Trainers & staff → Invite person.
6. **Assign trainers.** People → Batches → ⋯ → Edit batch. A trainer sees nothing until they are assigned to a batch.
7. **Check the rules.** Admin → Settings → Attendance rules: how long attendance stays open, the longest time a trainer may choose, and how often the QR code changes.

## Roles

| Role | Can |
|---|---|
| Owner | Everything, including billing |
| Admin | Everything except billing. Cannot change owners. |
| Branch admin | Everything about classes, students and attendance in their own branch, and the trainers in it |
| Trainer | Take, view and correct attendance for batches they are assigned to. Cannot mark a student excused. |

You cannot change your own role, and an institution always keeps at least one active owner.

## Everyday jobs

- **A student has a new phone:** People → Students → ⋯ → Reset phone, and give a reason. Their old phone is signed out. They log in on the new one with the same password.
- **A student forgot their password:** ⋯ → New activation code. They choose "First time" and set a new password on their registered phone.
- **Correct a register:** Attendance → Sessions → open the session → pencil. A reason is required. The record is marked "Manual" with your name, and earlier values are kept.
- **Someone claims the app refused them:** Attendance → Rejected scans shows the time and the reason.
- **A student leaves:** ⋯ → Turn off access. Their past attendance stays.
- **Who changed what:** Admin → Audit log.

Average attendance counts closed sessions only and leaves out excused students.

**Locked out?** After 8 wrong passwords an account waits up to 10 minutes.
