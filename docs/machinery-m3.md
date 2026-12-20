# Machinery Documents — M3 machine and document management

M3 adds `/machinery-documents` and `/machinery-documents/[id]`. It uses the
M1 database schema and the M2 machinery document-type catalog. No database
migration, new package, or infrastructure change is expected. Verify the
updated M1 cleanup Edge Function is deployed before enabling uploads.

## Behaviour and decisions

- A machine has a required name only; duplicate names are allowed so distinct
  machines of the same model can coexist. Cards display the document count.
- Admin/super admin roles can create/delete machines and upload/delete
  documents. Regular users can read and download. Server Actions check roles;
  the existing M1 RLS policies remain the authoritative boundary.
- Each machine may hold one document of each machinery document type.
  The detail page filters the type catalog using the machine's current
  documents. The database uniqueness and foreign key constraints also enforce
  this during races and concurrent uploads.
- Upload uses the existing browser-to-storage TUS helper, with progress and
  pending state, so large files do not pass through a Next.js Server Action.
  Paths use `machinery/{machineId}/{typeId}/{uuid}-{fileName}`. A short
  extension is preserved for long filenames. The storage object and size are
  checked before metadata is inserted. The input is validated and the insert
  fields are explicitly whitelisted. A failed or ambiguous metadata insert
  leaves any unreferenced upload for the scheduled M1 cleaner instead of
  risking deletion of a successfully registered file.
- A document's expiration is optional. The local date input preserves the
  selected YYYY-MM-DD string without converting a local midnight to UTC.
  Status uses the UTC calendar date (the expected database timezone); dates
  equal to today are active. Existing worker/company status behaviour is
  unchanged. Creation and expiration display use locale-aware UTC dates.
- Document downloads look up the document by both machine and document ID,
  validate its stored path, and issue a short-lived signed attachment URL using
  the existing public Supabase URL configuration. No raw path is accepted
  from the client for signing or deletion.
- A document's metadata is deleted before attempting storage removal. If
  removal fails, the orphan cleaner handles the remaining file and the UI
  reports that physical cleanup is pending. Deleting a machine cascades its
  metadata; the scheduled M1 cleaner handles its files. A machine referenced
  by a collection cannot be deleted. No storage files are deleted before this
  database restriction has been checked.
- The details table supports sorting by type, filename, creation timestamp and
  expiration date. Regular users still have the Download action column.
- Both message files include all new UI labels, feedback, and accessibility
  labels. Spanish remains the only enabled route locale.

Collection selection, public share and ZIP integration are intentionally
reserved for M4/M5.

## Development verification

From the application repository root (Node 24+):

```powershell
node --test tests/machinery-documents.test.mjs
node --test tests/machinery-document-types.test.mjs
node --test integrations/supabase/tests/cleanup-orphaned-files.test.mjs
docker exec -w /app docs-hub npx tsc --noEmit
docker exec supabase-db psql -U postgres -d postgres -c "SHOW timezone;"
```

The database timezone should be UTC or equivalent (e.g. Etc/UTC) for the
UTC calendar comparison to match the M1 RPC. If it is not, address the date
policy before proceeding with collection integration.

The M3 tests mock actual Server Action queries and storage operations to cover
permissions, input validation, ownership, ordering of writes/deletes, URL signing,
error mapping, expiration, filename handling and language parity. They do not
perform a live upload or signed download.

If the new route is not visible after applying the patch, restart the development
container to reload the App Router's route tree.

## Manual acceptance tests

Use a development instance. Create two document types (e.g. M3 Insurance and
M3 Inspection), and two machines with different names or the same name.

1. Verify both machines appear in the new sidebar route, including a zero
   document count. Open a machine and verify its name and breadcrumb.
2. Upload a real PDF under M3 Insurance, choosing today's date. Confirm the
   progress/save feedback, document count and active status. Verify the type
   no longer appears in the available-type dropdown of that machine.
3. Upload the same type on the other machine; it must remain available there.
4. Add a different document with yesterday's date; verify expired status.
   Add another type without a date; verify no-expiration status. Sort by each
   sortable column, including expiration rather than upload date.
5. Download the PDFs, verify the browser can use the signed URL and the
   resulting file content is correct. The API key and service role must not
   be exposed to the browser in this process.
6. Verify deletion cancellation. Delete one document and verify it disappears,
   the type becomes available again, and the machine count decreases. Verify
   its file is removed or cleanup-pending is reported.
7. Delete a disposable machine with documents. Verify its metadata and count
   disappear. The old files are cleared by the scheduled orphan cleaner.
8. Verify a missing/invalid machine ID shows not found, and that narrow layouts
   and large type lists are usable. Try a long filename.
9. If a regular user account is available, verify view/download works, and
   create/upload/delete controls are absent. M1 and the mocked M3 actions
   cover server-side access; the live UI role test can be repeated in M6.
10. The referenced-machine deletion UI scenario will be verified during M4
   once the collection selection UI exists (M1 tests the restriction already).

Keep test machines/documents for M4 if useful. Test with only disposable files.

The M3 mocked tests and M1/M2 regression tests were run in the supplied
workspace. Full type checking, live Supabase Storage `info` compatibility,
and browser testing still require the development stack.
