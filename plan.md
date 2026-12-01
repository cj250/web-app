<!--
HISTORICAL DOCUMENT: this plan describes work that has already been completed
and parts of it are no longer accurate (e.g. it references localStorage-based
sessions, which were replaced by server-side tokens + rotating refresh
cookies). It is kept for reference only — do not treat it as a current
description of the codebase. See README.md for the actual setup and design.
-->

Plan for adding authentication and RBAC:

1. Audit current auth setup
   - Review existing auth types and storage in src/lib/auth.ts.
   - Identify missing login/registration UI and route usage.

2. Implement auth core
   - Extend auth types to ADMIN/USER roles.
   - Add registration support with default USER role.
   - Use localStorage for user/session persistence and cookies for server-authenticated API access.
   - Add login/logout handling in useAuth and integrate AuthProvider.

3. Add protected routes and admin guard
   - Create /login and /register routes.
   - Create /admin route and admin-only route guard logic.
   - Protect existing app routes by redirecting unauthenticated users to /login.

4. Build admin panel and API
   - Add admin user list page with role assignment controls.
   - Add backend handler for /api/users that validates ADMIN cookie and returns/upserts user data.
   - Use client-side fetch from admin panel.

5. Add login redirect behavior
   - After login/registration, redirect USER to /dashboard and ADMIN to /admin.

6. Verify changes
   - Build the app to confirm no type or route generation errors.
   - Ensure login, registration, admin panel, and redirects behave correctly.
