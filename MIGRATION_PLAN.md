<!--
HISTORICAL DOCUMENT: this plan describes work that has already been completed
and parts of it are no longer accurate (e.g. it references localStorage-based
sessions, which were replaced by server-side tokens + rotating refresh
cookies). It is kept for reference only — do not treat it as a current
description of the codebase. See README.md for the actual setup and design.
-->

# Migration Plan: In-Memory to SQLite with Prisma

## Phase 1: Setup & Installation
- [ ] Install Prisma CLI and dependencies (`prisma`, `@prisma/client`, `bcrypt`)
- [ ] Initialize Prisma configuration with SQLite
- [ ] Create `.env.local` with DATABASE_URL pointing to SQLite file

## Phase 2: Schema & Database
- [ ] Create `prisma/schema.prisma` with User model
- [ ] Define fields: id (UUID), email, passwordHash, role, createdAt, updatedAt
- [ ] Run `prisma migrate dev` to create database and tables
- [ ] Create seed script `prisma/seed.ts` to create admin@tasks.app user

## Phase 3: Update Auth Logic
- [ ] Replace in-memory `users-store.ts` with Prisma-based functions
- [ ] Update `findUserByEmail()` to query database
- [ ] Update `createUser()` to insert into database with bcrypt hashing
- [ ] Update `verifyUserPassword()` to use bcrypt.compare()
- [ ] Keep `findUserById()`, `updateUserRole()`, etc. database-backed

## Phase 4: Add /api/reset Endpoint
- [ ] Create `POST /api/reset` endpoint (dev/test only)
- [ ] Deletes all users and re-seeds admin account
- [ ] Protected by environment check (dev only)

## Phase 5: Update Server Auth Routes
- [ ] Update `handleAuthLogin()` to use new database functions
- [ ] Update `handleAuthRegister()` to use new database functions
- [ ] Remove/update any refresh token in-memory store references if needed

## Phase 6: Testing & Cleanup
- [ ] Test login with seeded admin@tasks.app / admin123
- [ ] Test registration of new user
- [ ] Test /api/reset endpoint
- [ ] Verify bcrypt password hashing works
- [ ] Remove old in-memory code/comments
