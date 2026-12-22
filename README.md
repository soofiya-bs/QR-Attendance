# SBS Attendance

Multi-tenant QR attendance for academies, colleges and schools. **Phases 1 and 2 (foundation and core attendance) are built.** See [the plan](docs/PLAN.md) and [the Phase 2 report](docs/PHASE-2-REPORT.md).

Guides: [administrators](docs/ADMIN-GUIDE.md) · [trainers](docs/TRAINER-GUIDE.md) · [students](docs/STUDENT-GUIDE.md) · [architecture](docs/ARCHITECTURE.md)

## Run it

You need Node 20.19 or newer (24 recommended) and Docker Desktop running.

```powershell
npm install
```

```powershell
npm start
```

| Address | What |
|---|---|
| http://localhost:3000 | Sign-up and "find your institution" |
| http://your-address.localhost:3000 | An institution |
| http://your-address.localhost:3000/student | The student app |
| http://localhost:8025 | Local inbox. Every email the app sends lands here; none leave this computer. |
| http://localhost:3000/design-system | Component library |
| http://localhost:3000/api/docs | API documentation |

Use Chrome or Edge: they open `*.localhost` addresses without any setup. `npm stop` stops everything and keeps the data.

**Phones:** a browser only gives a web page the camera over https, so a real phone cannot scan from this local copy. It needs a hosted copy. On this computer, the student app works in a second browser profile with a webcam.

## Work on it

`npm run dev` reloads on every change. It uses the same port, so run `npm stop` first.

| Command | Does |
|---|---|
| `npm run typecheck` | Checks types everywhere |
| `npm test` | Rules and API tests, in a separate `attendance_test` database |
| `npm run test:e2e` | Browser and accessibility tests against the running app (first run: `npx playwright install chromium`) |

Run the last two one after the other. Together they overload a typical laptop and time out.

## Rules for changes

- **New table:** add `tenant_id`, an RLS policy and grants in a new file in `packages/db/migrations`. Tests fail without the policy. Never edit a migration that has been applied.
- **New API route:** declare `access`, plus `permission` where needed. The server will not start otherwise. Add routes that take an ID to `tests/api/isolation.test.ts`.
- **Text:** goes in `apps/web/src/i18n/en.ts`, not in components.
- **Colours and shapes:** only from `packages/ui/src/tokens.css`.
- **Secrets:** only in `.env`, which `npm run setup` creates and Git ignores. Changing `APP_SECRET` cancels unused activation codes and any QR code on screen; nothing else.
