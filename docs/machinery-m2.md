# Machinery Documents — M2 document type management

M2 adds the locale-prefixed `/machinery-document-types` route and reuses the
existing company document type UI patterns, confirmation dialog, sortable header,
and sorting hook. No database migrations or infrastructure changes are required;
apply M1 first.

## Approach

- Only admin and super admin roles see the create/delete controls. Server
  actions also check the authenticated user's application role; the M1 database
  RLS remains the authoritative permission boundary.
- The create action trims names, rejects blank values, and translates the
  database's case-insensitive uniqueness violation.
- The delete action uses the M1 foreign keys to reject types referenced by either
  machinery documents or collections. Returning a deleted row prevents RLS-hidden
  or missing rows from appearing as successful deletions.
- Expected errors are returned as structured, translatable results rather than
  throwing exceptions whose messages may be hidden in production.
- Successful writes revalidate the locale-prefixed page pattern.
- The table sorts by name (locale-aware, numeric) and creation timestamp, in
  ascending/descending order. The displayed creation date uses UTC to avoid
  inconsistent server/client calendar dates.
- The sidebar, breadcrumbs and home page link to the new route. Both message
  files contain every M2 label and error. The Spanish-only locale routing
  configuration is unchanged, so English is not exposed as an active route.
  Existing English navigation and document type card/page keys are also filled in
  where necessary; other older English namespaces remain for later milestones.

## Test commands

Run from the application repository root (Node 24+):

```powershell
node --test tests/machinery-document-types.test.mjs
node --test integrations/supabase/tests/cleanup-orphaned-files.test.mjs
```

The new tests exercise server action queries, role checks, error handling,
localized revalidation and translation key parity using mock clients. They do
not replace M1's PostgreSQL integration tests.

In the running development app container, check TypeScript and lint:

```powershell
docker exec -w /app docs-hub npx tsc --noEmit
docker exec -w /app docs-hub npx eslint 'app/[locale]/machinery-document-types' components/machinery-document-types config/site.ts config/breadcrumbs.ts components/layout/app-sidebar.data.ts components/sortable-table-header.tsx 'app/[locale]/page.tsx' types/machinery.ts
```

## Local acceptance tests

1. Sign in as admin or super admin and navigate using the home card and
   sidebar. Verify the breadcrumb and title in Spanish.
2. Create two types with names like `M2 Test 10` and `M2 Test 2`. Verify both
   appear immediately and name sorting uses natural numeric order.
3. Try to create `m2 test 2` again, including extra spaces. Verify the localized
   duplicate-name message and a single stored row.
4. Verify sort direction toggles for both Name and Creation Date.
5. Cancel a deletion; verify the row remains. Confirm deletion of an unused
   type and verify the row disappears.
6. Sign in as role `user`. Verify the list appears but creation and deletion
   controls do not. RLS must continue to reject direct mutations.
7. Check the page and confirmation dialog on a narrow screen.
8. Deleting a type referenced by a machine document or collection must show an
   in-use error. M1 has already verified the database restriction; repeat the
   end-to-end UI check when M3/M4 expose the corresponding records.
9. Delete any remaining temporary test types when finished.

Ten mocked M2 tests passed in the supplied workspace. Full TypeScript/lint,
browser interactions and production build still need validation in the
development environment because the supplied archive did not contain installed
Node dependencies or a running application stack.
