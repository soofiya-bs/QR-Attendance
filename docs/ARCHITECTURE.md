# Architecture as built (Phase 2)

| Part | Location | Job |
|---|---|---|
| Web | `apps/web` | All pages. `src/proxy.ts` picks sign-up or an institution from the address and passes `/api/*` to the API. |
| API | `apps/api` | Fastify. Login, permissions and all data access. |
| Worker | `apps/worker` | Sends queued email, records sessions that ended on time, removes expired logins. |
| Rules | `packages/core` | Roles, permissions, scan rules, import format and web-address rules, shared by API and web. The API decides; the web app only hides what you cannot use. |
| Database | `packages/db` | Migrations, RLS policies, and `withTenant`, the only way routes reach data. |
| Design | `packages/ui` | Tokens and components. |

## How a request is handled

1. Writes must come from the same address as the page (Origin check).
2. The subdomain is looked up through `resolve_tenant`, the only cross-institution lookup the app may make.
3. The login cookie is looked up **inside that institution**, so a cookie from another one finds nothing.
4. The route's permission is checked, then branch scope.
5. The work runs in one transaction with the institution set, and PostgreSQL filters every row.

## How a scan is decided

1. **The code.** `session.window.signature`, signed with a key derived from `APP_SECRET` for that institution. It changes every 15 seconds by default, and only the current and previous codes are accepted.
2. **The phone.** On first login the browser creates a signing key that cannot be exported, and the server stores its public half. Each scan is signed with it, so copying a login to another phone is not enough. One active phone per student and one student per phone are unique indexes in the database.
3. **The rules**, in `packages/core/src/scan.ts`, in this order: forged → wrong phone → already marked → late → wrong batch → expired → phone already used in this session → trainer marked absent → present.
4. **The clock** is the database's. A scan takes a shared lock on the session and closing takes an exclusive one, so no accepted scan is later than the closing time.
5. **Refused scans** are saved in the same transaction that decided them.

The register is frozen when a session starts, so moving a student later does not change past attendance. A student with no record in a closed session is absent; no "absent" rows are written.

**Limit of any QR system:** a student in the room can send a live picture of the code to an absent friend, who has 15 to 30 seconds to use it on their own phone. A shorter rotation narrows this. Location and network checks (Phase 5) close most of it.

## Live updates

The API publishes "something changed" through Redis with no names or numbers in it. Screens listen over Server-Sent Events, then ask the API for what they are allowed to see. They also refresh on a timer, so a missed message only means a short delay.

## Database roles

| Role | Used by | Can |
|---|---|---|
| `att_owner` | Migrations only | Own the tables |
| `att_app` | API | Read and write rows of the current institution. Cannot change the audit log, registers, refused scans or correction history, or read queued emails. |
| `att_worker` | Worker | Send email, close sessions whose time is up and remove expired logins, across institutions. Cannot read people, branches or attendance. |

## Decisions worth knowing

- **Email uses an outbox table.** The email is saved in the same transaction as the change that needs it, and links are erased after sending. Delivery is "at least once": a crash at the wrong moment can send a duplicate, never lose one.
- **Redis holds rate limits and carries live hints.** If it is down, each API process counts attempts itself and screens refresh on their timer. Scanning keeps working.
- **The closing time does not depend on the worker.** The API refuses scans from the exact closing moment; the worker only records it.
- **Spreadsheets are read in the browser**, so the server never opens an uploaded file. It checks every row again.
- **Email links carry their token after `#`**, so it never reaches server logs. Confirming needs a click, because mail scanners open links automatically.
- **Hosting requirement:** the load balancer must *append* the visitor's address to `X-Forwarded-For`, and the API must not be reachable directly. Rate limits per address rely on this.
- **Subdomains need** a wildcard DNS record and a wildcard certificate.
