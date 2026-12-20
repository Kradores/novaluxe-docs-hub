# Machinery Documents — M1 database foundation

This milestone changes only the application repository, `novaluxe-docs-hub`.
No existing migrations or data are modified. The UI, translations, collection
creation and ZIP worker will be added in later milestones.

## Database contract

- `machinery_document_types`: unique case-insensitive names.
- `machines`: required nonblank name; names may repeat.
- `machinery_documents`: one document per machine/type; optional expiry
  date, nonnegative size, unique storage path. Deleting a machine cascades
  to its document metadata, but a type in use cannot be deleted.
- `collection_machinery_document_types` and `collection_machines`:
  unique collection/type and collection/machine pairs. Deleting a collection
  cascades to both join tables; a referenced machine/type cannot be deleted.
- Row-level security uses the existing `public.has_role()` helper.
  Users with a recognized role can read; admins and super admins can mutate.
  Unassigned identities and anonymous clients cannot access these records.
- Existing `public.audit_delete()` records deletions of machines, document
  types, and documents, including cascaded document deletes.
- `get_active_machinery_documents(machine_ids uuid[], machinery_document_type_ids uuid[])`
  is a security-invoker function available to authenticated and service-role
  clients. It returns selected document IDs, machine IDs and names, document
  type names, filenames, storage paths and sizes. Expiration is inclusive of
  the database's current calendar date. Empty selections return no rows.

The existing private `documents` bucket is reused. Later upload code will
use `machinery/{machineId}/{typeId}/{uuid}-{fileName}`.
Physical file cleanup is separate from metadata deletion, as it is for other
document categories.

## Development verification

From the application repository root, with the development Supabase stack
running, apply the new migration using the usual tracked migration workflow
(e.g. Supabase CLI with the existing development database URL):

```bash
npx supabase db push --workdir integrations --db-url "$DATABASE_URL" --dry-run
npx supabase db push --workdir integrations --db-url "$DATABASE_URL"
```

Set DATABASE_URL to the development connection string through your normal
secret-management process. Review the dry run first; it should contain only
the intended pending migration(s). Do **not** rerun all historical SQL via
`init.sh` against an already initialized database.

Run the transaction-wrapped SQL acceptance tests as postgres in the local
development database:

```bash
docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
  < integrations/supabase/tests/machinery-foundation.sql
```

The script uses isolated test identities with invitations and roles;
all fixtures are rolled back. It checks constraints, all five tables'
read/update policies, anonymous and roleless access, RPC filtering including
expiry today, service-role access, restrictions, cascade and audit logging.
Run only on development, not the production instance.

Run the cleanup tests with Node.js 24+ (no npm install required):

```bash
node --test integrations/supabase/tests/cleanup-orphaned-files.test.mjs
```

The seven mocked tests exercise pagination, preservation of referenced and
recent files, fail-safe behavior, dry run, deletion limits and removal errors.

## Deploy the Edge Function before enabling machinery uploads

The infrastructure Compose files bind-mount `volumes/functions` to the
Edge Runtime. The function source in the application repository does not
automatically become the deployed function. After the migration is applied,
copy **both** `index.ts` and the new `cleanup.ts` from
`integrations/supabase/functions/cleanup-orphaned-files/` into
`volumes/functions/cleanup-orphaned-files/` in the infrastructure repository.
Preserve the existing deployed Deno import configuration. Restart/recreate
the `functions` service using your usual Compose workflow.

For example, from the infrastructure repository root after the source patch
has been applied inside its nested application repository:

```bash
mkdir -p volumes/functions/cleanup-orphaned-files
cp volumes/novaluxe-docs-hub/integrations/supabase/functions/cleanup-orphaned-files/{index,cleanup}.ts \
  volumes/functions/cleanup-orphaned-files/
sh run.sh recreate functions
```

First validate the updated function in development in dry-run mode, with
`DRY_RUN=true` passed to the Edge Runtime service environment (the current
base Compose file does not automatically forward this variable).
Confirm the response is successful with no failed buckets and that referenced
files are not classified as orphans. Restore the normal configuration only
after verifying behavior. Do not trigger a destructive cleanup manually in
production just to test it.

The cleaner now scans all pages of references and files, including the
new machinery table. A failed reference or storage listing aborts
deletion for that bucket; other buckets can still complete. Failures return
HTTP 500 and identify the affected bucket in the response. This is not an
atomic storage/database snapshot; the existing minimum-file-age rule still
applies. Before enabling uploads, verify the deployed cleaner is the new
version, otherwise the old scheduled cleaner can treat machinery files as
orphans.

## Validation status

The Node cleanup tests passed in the supplied workspace. No PostgreSQL
server, Docker daemon or Deno runtime was available there, so the SQL
acceptance tests and actual Edge Runtime deployment must still be verified
in the development stack. No production access or migration was performed.
