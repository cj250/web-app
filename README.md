# UEDCL Operations Desk

A combined UEDCL operations app with authentication, role-based access control,
project/task management, and transformer asset tracking. Built with TanStack
Start (React 19), Prisma, and SQLite.

## Tech stack

- **Frontend**: React 19, TanStack Router, Tailwind CSS, shadcn/Radix UI
- **Backend**: TanStack Start server functions (`src/server.ts`)
- **Database**: SQLite via Prisma ORM
- **Auth**: HMAC-signed access tokens (15 min) + rotating refresh tokens
  (7 days, stored hashed, single-use) with bcrypt password hashing.
  The signing secret is server-side only — it is never shipped to the
  browser, and the server refuses to start in production without it.

## Prerequisites

- Node.js 22+ (or Bun)
- Bun is the canonical package manager (`bun.lock` + `bunfig.toml`); `npm`
  also works but keep `package-lock.json` in sync if you use it.

## Setup (local development)

```bash
# 1. Install dependencies (also runs `prisma generate` via postinstall)
bun install

# 2. Copy the environment template and fill in your own secret
cp .env.example .env
# then edit .env and set AUTH_TOKEN_SECRET to a random string, e.g.:
#   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

# 3. Apply database migrations
bun x prisma migrate deploy

# 4. Seed the database with test accounts
bun x tsx prisma/seed.ts

# 5. Start the dev server
bun run dev
```

The app will be available at the URL printed in your terminal (typically
`http://localhost:3000`).

> **Environment notes**
> - `AUTH_TOKEN_SECRET` is **required in production** — the server throws at
>   startup if it is missing. In development a built-in fallback secret is
>   used, with a loud warning.
> - Set `AUTH_DEV_FALLBACK=true` only for local development if cookies can't
>   be shared across ports. It makes login/register/refresh responses include
>   the raw refresh token (stored in localStorage by the client). Never set
>   it in production.
> - Set `TRUST_PROXY="false"` if the app is reachable directly without a
>   trusted proxy in front; otherwise client IP rate limiting can be spoofed
>   via `X-Forwarded-For`.

## Seeded login credentials

| Role   | Email               | Password  |
| ------ | ------------------ | --------- |
| Admin  | admin@uedcl.co.ug  | admin123  |
| Editor | editor@uedcl.co.ug | editor123 |
| User   | engineer@uedcl.co.ug | user123  |

The same accounts are created by `POST /api/reset` (development only, guarded
by `DEV_RESET_TOKEN`), so seed and reset always stay consistent.

## Running tests

```bash
bun run test
```

The suite covers:

- Input validation, rate limiting, task validation helpers (`src/lib/__tests__`,
  `src/hooks/__tests__`)
- Access-token signing/verification and refresh-cookie parsing
  (`src/lib/__tests__/session.test.ts`)
- Refresh-token rotation/revocation and the task store against a real temp
  SQLite database (`src/lib/__tests__/refresh-store.test.ts`,
  `tasks-store.test.ts`)
- End-to-end `/api/*` handlers — auth flows, task/project/transformer CRUD,
  authorization, admin role guards, and rate limiting
  (`src/server.test.ts`)

## Project structure

```
prisma/           Database schema, migrations, seed script
src/
  routes/         Pages (file-based routing): login, register, dashboard,
                  board, projects, projects/$projectId, admin,
                  activity, transformers
  lib/            Server-side logic: auth/session, users-store, tasks-store,
                  projects-store, validation, rate-limit, security headers,
                  activity log
  hooks/          Client-side data hooks: use-auth, use-tasks, use-projects
  components/     Shared UI components
  server.ts       API entry point (/api/* routes) and SSR handler
```

## Roles

- **ADMIN** — full access, manages user roles
- **EDITOR** — can view the user list, assign tasks to others, add/edit/remove
  transformers, and manage any project
- **USER** — manages their own tasks and any projects they own

## Transformers

Admins and editors can add, update (name, location, district, kVA rating,
status, last inspection date), and remove transformers from the Transformers
page. The same operations are exposed via `PATCH`/`DELETE` on
`/api/transformers/:id`.
