# Machinery Documents — M5 sharing, ZIP generation and attachment-only collections

M5 applies after M4. It has **two incremental patches**, one for the nested
application repository and one for the infrastructure repository. The only
new migration is `20261220170000_collection_manifest_and_attachments.sql`.
Do not modify previously applied migrations.

## Behaviour

- A collection can consist entirely of additional documents. At least one
  catalog selection or attachment is still required. Incomplete worker or
  machinery selections are still rejected. The existing browser-to-storage
  TUS attachment workflow is unchanged: expected attachments are counted
  when the collection record is created; a failed upload can leave the
  record with fewer attachments. An empty actual manifest cannot become a
  ready archive, and the worker corrects the stored count to the actual
  archived document count on successful generation.
- The download page reads the current collection ZIP status during the
  initial request, without a manual check. Ready collections immediately
  show a large centered download button at the top. If the content (excluding
  the second button) extends past the viewport, the same action appears at
  the bottom. Resizing or changing the content height re-evaluates this without
  causing a resize loop. A not-ready collection displays its status and a
  manual check-again control; opening the page does not start ZIP generation.
- The shared preview and ZIP worker use the new
  `get_collection_document_manifest(p_collection_id)` service-role-only
  database RPC. It uses the existing relationship tables and expiry rules,
  includes additional documents and distinguishes owners by ID. It returns
  one JSON array so a PostgREST row count cap cannot silently omit documents.
  Expired collections return no manifest. No raw storage path is sent to
  the preview client. The ZIP is a snapshot at generation time, whereas
  the preview reflects the current valid documents; unchanged existing
  archives are not automatically regenerated.
- The public route was previously listed as an exact `/share` match, not the
  actual `/share/[token]` route. M5 permits a single-token share URL without
  sign-in. The unguessable existing share token is the access credential,
  and the server validates the token and expiration separately for every
  status, preview and download request. Only a ready canonical
  `collections/{collectionId}.zip` can be signed, with download disposition
  and a lifetime capped at the remaining collection validity and ten minutes.
  Already issued URLs cannot be revoked before their expiry by this code.
  Share routes request no indexing/referrer forwarding. No anonymous table
  read grants are added. Anonymous execute access to the legacy active
  company/worker RPCs is removed; authenticated legacy callers and the
  service role retain execution. The ZIP job policy now permits recognized
  authenticated roles to read progress, only admin/super admin to write,
  and service-role background processing remains available.
- ZIP folders keep the existing layout, with a new machinery group:

  ```text
  company-documents/<type>/<filename>
  workers/<worker>/<type>/<filename>
  machinery/<machine>/<type>/<filename>
  uploaded-documents/<filename>
  ```

  Same-name entities/types or sanitized filename collisions receive distinct
  suffixed paths. The worker includes all selected active documents (including
  expiry today for machinery), computes total bytes from the same manifest and
  updates actual document count on successful generation. Download progress
  progresses to 90%, followed by upload and completion at 100%. Progress
  writes are serialized and flushed before completion. ZIP generation remains
  in the separate infrastructure worker; the old unused application Edge
  Function source is not deployed or modified.

## Deployment order (development)

1. Do not queue ZIP jobs during the upgrade. Apply the application patch
   from the nested repo and infrastructure patch from its parent repo.
2. Apply the new tracked migration with the same working DB URL used for M4.
   Review the dry run before applying. Do not share connection credentials or
   sensitive debug output.

   ```powershell
   docker exec -w /app docs-hub npx supabase db push --workdir integrations --db-url $dbUrl --dry-run --debug
   docker exec -w /app docs-hub npx supabase db push --workdir integrations --db-url $dbUrl --debug
   docker exec supabase-db psql -U postgres -d postgres -c "NOTIFY pgrst, 'reload schema';"
   ```

3. From the infrastructure root, rebuild and restart the worker using the
   active development Compose file. The Dockerfile copies the new manifest
   helper so production builds also compile it.

   ```powershell
   docker compose -f docker-compose.dev.yml up -d --no-deps --build --force-recreate zip-worker
   docker restart docs-hub
   docker logs --tail 60 supabase-zip-worker
   ```

## Automated development verification

From the app repository:

```powershell
Get-Content -Raw integrations/supabase/tests/machinery-share.sql |
    docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1

Get-Content -Raw integrations/supabase/tests/machinery-collections.sql |
    docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1

node --test tests/machinery-share.test.mjs tests/machinery-collections.test.mjs tests/machinery-document-types.test.mjs tests/machinery-documents.test.mjs integrations/supabase/tests/cleanup-orphaned-files.test.mjs
docker exec -w /app docs-hub npx tsc --noEmit
```

From the infrastructure root:

```powershell
node --test volumes/zip-worker/collection-documents.test.mjs
docker exec -w /app supabase-zip-worker npx tsc --noEmit
```

The SQL tests roll back fixture changes and check attachment-only creation,
fully empty rejection, mixed manifests, exact files/byte counts, exclusion
of expired and unrelated documents, duplicate machine names, role access and
expiry. All 62 application Node tests (47 previous + 15 additions) and 11
ZIP-worker Node tests passed in the supplied workspace. Live PostgreSQL,
full TypeScript compilation, actual archiver streaming, signed URL access,
and browser viewport tests must be verified in the development stack.

## Manual acceptance

1. Create a collection with only one or more real additional documents.
   Verify the count, details, and preview. An entirely empty collection
   cannot be created.
2. Open the retained machinery-only, mixed, and attachment-only share links
   before generating ZIPs. Check not-ready status and the matching preview
   sections. Open the same links in a private/incognito window with no login.
3. Generate each ZIP through the authenticated administrator collection UI.
   Observe progress and verify each reaches ready. The share viewer is not
   responsible for enqueuing jobs.
4. Open a ready link in a fresh tab. Verify the download control is visible
   immediately without clicking Check. Download and extract each archive.
   For the M4 machine with one valid and one expired document, only the
   valid file should appear under `machinery/<machine>/<type>/`.
   Compare the mixed archive with the company, worker, machinery and
   attachment preview lists. Attachment-only archives should contain
   `uploaded-documents/` entries without other groups.
5. On a long ready preview, verify a second equally prominent centered
   download button at the bottom, and both buttons yield the same ZIP.
   On an entire preview fitting the viewport, only the top button appears.
   Resize the browser (or use mobile device emulation) to move between the
   two cases. There should be no horizontal overflow.
6. Verify an invalid share token doesn't disclose anything, and an expired
   disposable collection cannot display the preview or obtain a signed URL.
   Do not change production collection expiry to perform this test.
7. If possible, create two disposable machines with the same name and same
   document type, select both, and verify distinct ZIP folders and intact
   files. Check a company/worker-only collection as a regression.

Retain successful collections/archives for M6 final deployment regression.
