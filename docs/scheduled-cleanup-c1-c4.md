# Scheduled maintenance recovery (C1–C4)

## Scope and safety

On 24 December 2026 production confirmed: `pg_cron` job 3 was succeeding but skipped HTTP calls because `kong_url` and `anon_key` were absent. Two Edge Functions were missing from the self-hosted mount. Both Vault inputs have since been provisioned and the PostgreSQL -> Kong -> Edge Runtime dry-run test succeeded. The emergency `manage_vault_secret` ACL fix was applied on production; the new migration makes it reproducible.

- Job 2 (expired ZIPs), job 3 (orphaned files), and job 4 (expired invites) remain paused until acceptance. The migration deliberately pauses these three jobs in every environment while preserving their IDs, schedules, owners and databases. Jobs 1 and 5 are not paused or rescheduled.
- The Vault-management RPC is service-role-only, pins its search path and fixes the Vault update argument order. The existing SQL-only `cleanup_expired_collections()` RPC also denies browser roles while permitting the database scheduler and service role. The deploy script sets the actual anonymous JWT and returns a nonzero exit code on failures.
- The queue helper allows only the three known cleanup endpoints, only `http://kong:8000`, and only an anon-role legacy JWT. Missing/invalid inputs fail loudly. It does not send the service-role key or other reusable privileged credentials through `pg_net`.
- The five-minute token is random, stored as SHA-256 in a non-exposed schema, tied to a specific function and atomically consumed once through a service-role-only RPC. The wrapper rejects non-POST requests, malformed/missing/used/expired tokens and RPC failures before invoking any deletion. The actual runtime outcome and dry-run flag are recorded in `cleanup_internal.requests`. Audit rows are pruned after 30 days during later enqueues. `pg_net` responses may expire before the audit row does.
- Because browser database roles could read the `pg_net` request queue in production, this is **one-action authorization, not proof of scheduler identity**: someone with direct queue access could race to consume a nonce for the same intended action. They cannot authorize a different endpoint, replay it or choose a different dry-run mode. No privileged reusable key is placed in the queue. Do not publish queue headers or token values.
- The ZIP cleanup uses a bounded batch of 500 expired ready records, validates the canonical collection ZIP path, and clears only unchanged expired metadata before deleting the file. If storage deletion fails, the object is eligible for the orphan sweep after the normal age threshold; the failed request is recorded. Database and storage operations are still not a single transaction. The invites cleanup uses the same expired/unaccepted predicates for dry-run and live deletion. `DRY_RUN=true` protects all three functions.
- Only `volumes/functions` changes in the infrastructure repository. There are no new frontend dependencies, UI changes, build changes or translations.

## Development deployment (Windows PowerShell)

Apply the two patches in their respective Git roots. Keep unrelated working-tree changes untouched. The app patch intentionally does not change the already-deployed orphan cleanup `deno.json` or its paginated cleanup helper. It adds scoped import maps for the two new runtime workers.

From the app repo (`volumes/novaluxe-docs-hub`):

```powershell
$patch = "$env:USERPROFILE\Downloads\novaluxe-docs-hub-cleanup-c1-c4.patch"
git apply --check --ignore-space-change "$patch"
git apply --ignore-space-change "$patch"
```

From the infrastructure root:

```powershell
$patch = "$env:USERPROFILE\Downloads\supabase-novaluxe-docs-hub-cleanup-c1-c4.patch"
git apply --check --ignore-space-change "$patch"
git apply --ignore-space-change "$patch"
```

Stop if either check fails; do not force application. The patches mirror the shared helper and the three function entry points between repositories. Keep them synchronized on subsequent edits.

### 1. Unit regression (no database changes)

From the application repo:

```powershell
node --test integrations/supabase/tests/scheduled-cleanup.test.mjs integrations/supabase/tests/cleanup-orphaned-files.test.mjs tests/machinery-document-types.test.mjs tests/machinery-documents.test.mjs tests/machinery-collections.test.mjs tests/machinery-share.test.mjs
docker exec -w /app docs-hub npx tsc --noEmit
docker exec -w /app docs-hub npx tsc -p tsconfig.scripts.json
```

In the supplied workspace the 16 new tests and 62 earlier application tests passed on Node 24. The unchanged ZIP-worker suite passed 11 tests. Full TypeScript compilation, real PostgreSQL, the Deno runtime and actual HTTP/storage outcomes must still be verified in your development stack; the workspace has no PostgreSQL/Edge Runtime or installed app dependencies.

### 2. Prepare the development database

Only run the following commands against the **development stack**, never the production server. Pause the three HTTP jobs before any function recreation:

```powershell
docker exec supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "SELECT cron.alter_job(jobid, active := false) FROM cron.job WHERE jobname IN ('cleanup-expired-zips','cleanup-orphaned-files','cleanup-invites') AND active;"
```

Inspect the cron owners, schedules and history:

```powershell
docker exec supabase-db psql -U postgres -d postgres -c "SELECT jobid, jobname, username, schedule, active FROM cron.job ORDER BY jobid;"
```

The three HTTP jobs are expected to be owned by `postgres`. If not, stop and investigate rather than silently changing owner or privileges.

From app repo, use the same Supabase CLI version and direct Docker database connection that worked for M1–M5:

```powershell
$dbPassword = (docker exec supabase-db printenv POSTGRES_PASSWORD).Trim()
$dbUrl = "postgresql://postgres:$([uri]::EscapeDataString($dbPassword))@db:5432/postgres?sslmode=disable"
docker exec -w /app docs-hub npx supabase db push --workdir integrations --db-url $dbUrl --dry-run --debug
```

Expect only `20261224190000_secure_scheduled_cleanup.sql`. Then:

```powershell
docker exec -w /app docs-hub npx supabase db push --workdir integrations --db-url $dbUrl --yes --debug
docker exec supabase-db psql -U postgres -d postgres -c "NOTIFY pgrst, 'reload schema';"
Remove-Variable dbPassword, dbUrl
```

Do not share credentials from CLI debug output.

### 3. Run rollback-only SQL acceptance tests

From app repo:

```powershell
Get-Content -Raw integrations/supabase/tests/scheduled-cleanup.sql |
    docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1
```

The test uses fake Vault values and a transaction that rolls back. Even queued `pg_net` requests are rolled back before dispatch. It validates access grants, update-secret semantics, missing/invalid settings, endpoint allowlisting, rejection of service-role JWTs, scoped one-time consumption, expiry and immutable audit completion. Run this **only in development**, never production.

### 4. Initialize development Vault and deploy functions in dry-run mode

The bootstrap script must run after the migration, in the development application container with `SUPABASE_URL=http://kong:8000`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` provided by its environment:

```powershell
docker exec -w /app docs-hub npx tsc -p tsconfig.scripts.json
docker exec -w /app docs-hub node dist-scripts/add-supabase-db-vault.js
```

Expect `created` or `updated` for both keys, without printing their values. If variables are missing, stop; use the verified production-style Vault bootstrap procedure or configure the development container, not plaintext credential arguments.

From the infrastructure root create a private temporary override and recreate only the functions service:

```powershell
$override = Join-Path $env:TEMP "novaluxe-cleanup-c1-c4-dry-run.yml"
@'
services:
  functions:
    environment:
      DRY_RUN: "true"
'@ | Set-Content -Encoding utf8 $override
docker compose -f docker-compose.dev.yml -f $override up -d --no-deps --force-recreate --wait --wait-timeout 120 functions
docker exec supabase-edge-functions printenv DRY_RUN
```

Expected `true`. The nested `../_shared/cleanup-auth.ts` import and per-function maps must be verified by actual calls, not just the container-level healthcheck.

### 5. Verify authorized requests and rejection of direct requests

Do not call a cleanup endpoint with a reusable privileged key. From PowerShell, with the Edge Runtime confirmed in dry-run mode, use the new database helper (one request per function):

```powershell
if ((docker exec supabase-edge-functions printenv DRY_RUN).Trim() -ne 'true') { throw 'Dry-run mode is not enabled' }
docker exec supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "SELECT public.enqueue_cleanup_job('cleanup-orphaned-files');"
docker exec supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "SELECT public.enqueue_cleanup_job('cleanup-expired-zips');"
docker exec supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "SELECT public.enqueue_cleanup_job('cleanup-invites');"
```

After allowing requests to complete, check the audit records and recent HTTP response codes (the following queries do not show tokens or secrets):

```powershell
docker exec supabase-db psql -U postgres -d postgres -c "SELECT function_name,http_request_id,created_at,consumed_at,completed_at,succeeded,dry_run FROM cleanup_internal.requests ORDER BY created_at DESC LIMIT 10;"
docker exec supabase-db psql -U postgres -d postgres -c "SELECT id,status_code,timed_out,error_msg,content FROM net._http_response ORDER BY created DESC LIMIT 3;"
```

All three should have consumed/completed timestamps, `succeeded=t`, `dry_run=t`, HTTP 200, zero deletions and no failed buckets. If a legacy stored ZIP path is unexpected, the ZIP function returns an error rather than deleting it. Inspect the error; don't override it.

Verify a direct call with the anon key but no nonce is rejected:

```powershell
@'
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!key) throw new Error('Anonymous key missing');
for (const name of ['cleanup-orphaned-files','cleanup-expired-zips','cleanup-invites']) {
    const response = await fetch(`http://kong:8000/functions/v1/${name}`, {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': 'application/json' }, body: '{}'
    });
    console.log(name, response.status);
    if (response.status !== 401) process.exitCode = 1;
}
'@ | docker exec -i docs-hub node --input-type=module
```

Expected HTTP 401 three times. Keep the three HTTP cron schedules paused and functions in dry-run mode until all development checks pass. For actual deletion testing, use only disposable development data; do not run live cleanup against production before reviewing reference counts and the new audit records.

## Production rollout (C5, after development acceptance)

Commit only the intended paths and push both repos. Review both remote commits before rollout. Confirm backups and the emergency ACL fix remain valid. The three HTTP cron jobs were paused in production; leave them paused. Build a temporary builder-stage image containing the new migration, dry-run the CLI, apply the single migration and reload PostgREST. Synchronize the production sources while functions are stopped or still in dry-run mode. Recreate only Edge Functions with `DRY_RUN=true`; existing Next.js and ZIP worker images can keep serving. Test each authorized enqueue and anonymous-only rejection exactly as in development. Recheck storage references and expired invitation/ZIP workload, then restore normal function configuration and re-enable the three existing cron jobs. No production fixture SQL or manual live deletion. Verify actual scheduled execution using `cleanup_internal.requests` and `cleanup_logs`. The bootstrap script will be compiled into the next application image; it is not needed to recreate the already-populated production Vault.
