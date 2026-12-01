# UEDCL Operations Desk

A combined UEDCL operations app with authentication, role-based access control,
project/task management, and transformer asset tracking. Built with TanStack
Start (React 19), Prisma, and SQLite.

## Tech stack

- **Frontend**: React 19, TanStack Router, Tailwind CSS, shadcn/Radix UI
- **Backend**: TanStack Start server functions (`src/server.ts`)
- **Database**: SQLite via Prisma ORM
- **Auth**: JWT access tokens (15 min) + rotating refresh tokens (7 days), bcrypt password hashing

## Prerequisites

- Node.js 20+
- npm

## Setup (local development)

```bash
# 1. Install dependencies
npm install

# 2. Copy the environment template and fill in your own secret
cp .env.example .env
# then edit .env and set AUTH_TOKEN_SECRET to a random string, e.g.:
#   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

# 3. Generate the Prisma client (required after every schema.prisma change)
npx prisma generate

# 4. Apply database migrations
npx prisma migrate deploy

# 5. Seed the database with test accounts
npx tsx prisma/seed.ts

# 6. Start the dev server
npm run dev
```

The app will be available at the URL printed in your terminal (typically `http://localhost:3000`).

## Seeded login credentials

| Role  | Email                | Password |
| ----- | -------------------- | -------- |
| Admin | admin@uedcl.co.ug    | admin123 |
| User  | engineer@uedcl.co.ug | user123  |

## Running tests

```bash
npm run test
```

Covers input validation, rate limiting, project permission logic, and task
validation helpers (`src/lib/__tests__`, `src/hooks/__tests__`).

## Project structure

```
prisma/           Database schema, migrations, seed script
src/
  routes/         Pages (file-based routing): login, register, dashboard,
                   board, projects, projects/$projectId, admin
  lib/            Server-side logic: auth/session, users-store, tasks-store,
                   projects-store, validation, rate-limit, security headers
  hooks/          Client-side data hooks: use-auth, use-tasks, use-projects
  components/     Shared UI components
  server.ts       API entry point (/api/* routes) and SSR handler
```

## Roles

- **ADMIN** — full access, manages user roles
- **EDITOR** — can manage users, assign tasks to others, and manage any project
- **USER** — manages their own tasks and any projects they own

## Task assignment

A task can be assigned to more than one person at once. Each assignee tracks
their own completion independently (`TaskAssignee` table: `completed`,
`completedAt` per person), and every task exposes a computed
`completionRate` — the fraction of assignees who've marked their part done.
Every task also records who assigned it (`assignedById`), shown in the UI as
"Assigned by: X". Only ADMIN/EDITOR can assign a task to someone other than
themselves, or to multiple people; a regular USER creating a task is
automatically its sole assignee.

Relevant endpoints:

- `POST /api/tasks` — accepts an optional `assigneeIds: string[]` (ADMIN/EDITOR only)
- `POST /api/tasks/:id/assignees` — add one or more people to an existing task
- `DELETE /api/tasks/:id/assignees/:userId` — remove someone
- `PATCH /api/tasks/:id/assignees/:userId/completion` — mark your own (or, for
  ADMIN/EDITOR/the task owner, someone else's) portion complete

## Project teams

Each project has a `ProjectMember` list (the project's owner is added
automatically when it's created). The owner, or an ADMIN/EDITOR, can add or
remove members from the project detail page. Note this currently controls
_team membership/visibility on the project page_, not who can see the
project in the first place — every authenticated user can still see every
project in the `/projects` list (see Known limitations below).

Endpoints: `POST /api/projects/:id/members`, `DELETE /api/projects/:id/members/:userId`.

## Activity log

An audit trail of notable actions — logins, registrations, role changes,
task and project create/update/delete, assignee and member changes — is
recorded in the `ActivityLog` table and viewable by ADMIN/EDITOR at
`/activity`, with a filter by action type. Logging is fire-and-forget
(`src/lib/activity-log.ts`): a logging failure never breaks the request
that triggered it.

## Security notes

- Passwords are hashed with bcrypt; never stored or logged in plain text
- All database queries go through Prisma (parameterized — no raw SQL string
  concatenation, no SQL injection surface)
- React escapes all rendered output by default (no XSS from task titles/descriptions)
- Login and registration are rate-limited (in-memory, per-IP)
- Responses include standard security headers (CSP, X-Frame-Options,
  X-Content-Type-Options, Referrer-Policy) — see `src/lib/security.ts`
- `AUTH_TOKEN_SECRET` must be set via environment variable, never hardcoded

## Known limitations

- The rate limiter is in-memory, so it resets on server restart and doesn't
  share state across multiple server instances. Refresh tokens no longer
  have this limitation — they're stored in the database (see below) — but
  a multi-instance deployment would still need a shared rate-limit store
  (e.g. Redis).
- Project _visibility_ is still all-or-nothing across every authenticated
  user — `ProjectMember` tracks team membership shown on the project page,
  but doesn't yet restrict who can view or list a project in the first
  place. Restricting the `/api/projects` list to members-only would be the
  natural next step.

## Refresh token storage

Refresh tokens are persisted in the `RefreshToken` table (see
`prisma/schema.prisma`), not kept in memory. Only a SHA-256 hash of each
token is stored, never the raw token itself, so a database leak alone
doesn't expose usable credentials. Each token is single-use: redeeming one
via `/api/auth/refresh` deletes it and issues a new one in the same
database transaction (`src/lib/refresh-store.ts`). Expired tokens are
cleaned up both lazily (on lookup) and via an hourly sweep.
