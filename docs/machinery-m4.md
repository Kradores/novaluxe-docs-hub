# Machinery Documents — M4 collection creation and details

Apply after M1, M2 and M3 to the application repository on the feature branch.
One new migration is required:
`20261220160000_create_document_collection.sql`.
There are no new npm dependencies and no infrastructure repository changes.

## Behaviour

- The collection dialog adds **Machinery types** and **Machines** tabs.
  Select catalog types first. The machines list shows machines with at least
  one document of those types, including expired documents so that warnings
  remain visible. Machines without matching documents are not listed.
- Missing and expired counts are scoped to the chosen types. Machinery
  documents expiring today and those without an expiration date are valid.
  Each selected machine must have at least one valid matching document.
  Missing/expired documents do not prevent a partially valid machine from
  being selected. The authoritative check is in PostgreSQL.
- Changing document types clears the corresponding machine/worker selection
  so the choice can be reviewed again. The shared fetch hook skips an empty
  type selection, cancels superseded requests, does not submit stale results,
  and supports retry after a query failure. A selected type group requires
  at least one entity, rather than silently omitting incomplete selections.
- Machinery-only collections, legacy company/worker collections, and mixed
  selections are supported. As before, attachment-only collections are not
  supported. Attachments still use the existing TUS upload flow.
- `create_document_collection` is a security-invoker RPC with explicit
  authenticated execute permission and an admin/super-admin DB role check.
  It validates input and all selected IDs, rejects laid-off workers, normalizes
  duplicate IDs, and creates the collection and all five selection join-table
  sets atomically. Any relationship failure rolls the operation back. The
  bogus previous insert into `collection_uploaded_documents` is removed;
  actual attachment rows continue to be written with
  `document_collection_id`.
- The initial collection count is the number of valid matching company,
  worker and machinery documents plus the declared number of attachments.
  Unlike the old implementation, expired company selections are not counted.
  Company/worker validity retains the legacy timestamp rule used by their
  active-document RPCs, while machinery retains the M1 calendar-date policy.
  Counts and selection relationships are not file snapshots. The existing
  attachment upload is a separate operation; failed uploads can leave an
  already-created collection with fewer attachments than the initial count.
  This patch does not introduce attachment retry/finalization or change the
  existing storage upload failure workflow.
- Collection details show selected machinery document types and machines.
  The dialog uses a compact, wrapping tab layout with scrollable content.
  Existing collections show empty machinery sections. Both message files
  include the new text and the matching construction-site namespaces.
- Public share and ZIP generation are intentionally **not** extended in M4.
  Do not generate or distribute a machinery collection until M5 is deployed.
  No existing migration is edited.

## Apply the migration in development

Use the same tracked Supabase CLI workflow/connection that succeeded for M1.
The dry run should show only `20261220160000_create_document_collection.sql`.
For example, from the nested app repository in PowerShell, with the development
containers running and the same `$dbUrl` used for M1:

```powershell
docker exec -w /app docs-hub npx supabase db push --workdir integrations --db-url $dbUrl --dry-run --debug
docker exec -w /app docs-hub npx supabase db push --workdir integrations --db-url $dbUrl --debug
```

Only run the second command after verifying the dry-run output. Keep credentials
and sensitive debug output private. Do not rerun all historical migrations.

Verify schema migration tracking and reload the PostgREST schema cache if needed:

```powershell
docker exec supabase-db psql -U postgres -d postgres -c "SELECT version FROM supabase_migrations.schema_migrations WHERE version = '20261220160000';"
docker exec supabase-db psql -U postgres -d postgres -c "NOTIFY pgrst, 'reload schema';"
```

## Automated development verification

```powershell
Get-Content -Raw integrations/supabase/tests/machinery-collections.sql |
    docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1

node --test tests/machinery-collections.test.mjs tests/machinery-document-types.test.mjs tests/machinery-documents.test.mjs integrations/supabase/tests/cleanup-orphaned-files.test.mjs
docker exec -w /app docs-hub npx tsc --noEmit
```

The SQL test creates isolated fixture users, catalog documents and collections
inside a transaction, tests role checks, count/selection combinations, expiry,
restrictions and cascades, and forces the final relationship insert to fail
to check rollback. Run it only in development: it temporarily adds a
constraint to the machinery relationship table, then rolls back every change.

The 13 new Node tests and 34 M1–M3 regression tests passed in the supplied
workspace. PostgreSQL, the complete Next.js TypeScript dependency tree, and
the live browser were not available there; the SQL/TypeScript/UI checks above
remain required.

## Manual acceptance (development)

Use the M3 machine with one valid and one expired document.

| Scenario | Expected result |
|---|---|
| Open the new collection dialog | Six tabs; no horizontal overflow |
| Open Machines without choosing machinery types | Prompt to select types first |
| Choose both types from the test machine, plus a type it lacks if available | Machine appears, expired warning 1, missing warning 1 if applicable |
| Choose only the expired type and select the machine | Creation is rejected with its name; no collection created |
| Choose the active and expired types, then select the machine | Machinery-only collection created with document count 1 |
| Change or clear machinery types after selecting a machine | Old selection clears; only newly matching machines appear |
| Select types without selecting a machine, while company docs are selected | Create disabled until selection completed or types cleared |
| Open the collection details | Correct selected types and machine names; expired type still listed as a selection |
| Try deleting a selected machine/type | In-use rejection; collection remains intact |
| Create a legacy company/worker collection | Existing workflow works, machinery details empty |
| Create a mixed collection with active company/worker/machinery docs and a real attachment | Count is the sum of valid matching documents plus the attachment; all details visible |
| Add several long attachment filenames | Filenames truncate; attachment list scrolls independently of the Add documents button |
| Open dialog on narrow viewport | Tabs wrap and list is scrollable; create control usable |
| Delete a disposable test collection through existing UI | Machinery selection links removed; machine and documents remain |

Keep at least one successful machinery collection and one mixed collection
for M5 share/ZIP testing. Do not generate their ZIPs yet.
