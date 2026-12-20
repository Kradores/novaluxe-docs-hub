-- Run as postgres against a migrated DEVELOPMENT database only.
-- All fixtures and assertions are isolated inside this transaction.
\set ON_ERROR_STOP on
begin;

-- Use the invitation mechanism already required by auth.users.
-- Keep the invitation insert separate so the auth trigger can see the rows.
create temporary table m5_accounts (
  id uuid primary key,
  role_name text not null,
  email text not null
) on commit drop;

insert into m5_accounts values
  ('f5111111-0000-4000-8000-000000000001', 'admin', 'm5-admin-' || gen_random_uuid() || '@example.invalid'),
  ('f5111111-0000-4000-8000-000000000002', 'super_admin', 'm5-super-admin-' || gen_random_uuid() || '@example.invalid'),
  ('f5111111-0000-4000-8000-000000000003', 'user', 'm5-user-' || gen_random_uuid() || '@example.invalid'),
  ('f5111111-0000-4000-8000-000000000004', 'roleless', 'm5-roleless-' || gen_random_uuid() || '@example.invalid');

insert into public.user_invitations (email, role_id, expires_at)
select a.email, r.id, now() + interval '1 day'
from m5_accounts a
left join public.roles r on r.name = a.role_name;

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
select id, email, '{}'::jsonb, '{}'::jsonb from m5_accounts;

insert into public.user_roles (user_id, role_id)
select a.id, r.id from m5_accounts a
join public.roles r on r.name = a.role_name;

insert into public.construction_sites (id, name)
values ('f5222222-0000-4000-8000-000000000001', 'M5 foundation test site f5222222');
insert into public.company_document_types (id, name) values
  ('f5333333-0000-4000-8000-000000000001', 'M5 Company f5333333');
insert into public.company_documents (id, company_document_type_id, file_name, file_path, expiration_date) values
  ('f5333333-0000-4000-8000-000000000002', 'f5333333-0000-4000-8000-000000000001', 'valid.pdf', 'm5/company/valid.pdf', null),
  ('f5333333-0000-4000-8000-000000000003', 'f5333333-0000-4000-8000-000000000001', 'expired.pdf', 'm5/company/expired.pdf', current_date - 1);
insert into public.worker_document_types (id, name) values
  ('f5444444-0000-4000-8000-000000000011', 'M5 Worker f5444444');
insert into public.workers (id, full_name, status) values
  ('f5444444-0000-4000-8000-000000000012', 'M5 Active Worker', 'active'),
  ('f5444444-0000-4000-8000-000000000013', 'M5 Laid Off Worker', 'laidOff'),
  ('f5444444-0000-4000-8000-000000000014', 'M5 Expired Worker', 'active');
insert into public.worker_documents (worker_id, worker_document_type_id, file_name, file_path, expiration_date) values
  ('f5444444-0000-4000-8000-000000000012', 'f5444444-0000-4000-8000-000000000011', 'valid.pdf', 'm5/worker/valid.pdf', null),
  ('f5444444-0000-4000-8000-000000000013', 'f5444444-0000-4000-8000-000000000011', 'laid-off.pdf', 'm5/worker/laid-off.pdf', null),
  ('f5444444-0000-4000-8000-000000000014', 'f5444444-0000-4000-8000-000000000011', 'expired.pdf', 'm5/worker/expired.pdf', current_date - 1);
insert into public.machinery_document_types (id, name) values
  ('f5555555-0000-4000-8000-000000000001', 'M5 Insurance f5555555'),
  ('f5555555-0000-4000-8000-000000000002', 'M5 Inspection f5555555'),
  ('f5555555-0000-4000-8000-000000000003', 'M5 Missing f5555555');
insert into public.machines (id, name) values
  ('f5666666-0000-4000-8000-000000000001', 'M5 Same Machine'),
  ('f5666666-0000-4000-8000-000000000002', 'M5 Same Machine'),
  ('f5666666-0000-4000-8000-000000000003', 'M5 Expired Machine'),
  ('f5666666-0000-4000-8000-000000000004', 'M5 Empty Machine');
insert into public.machinery_documents (machine_id, machinery_document_type_id, file_name, file_path, expiration_date) values
  ('f5666666-0000-4000-8000-000000000001', 'f5555555-0000-4000-8000-000000000001', 'today.pdf', 'machinery/m5/today.pdf', current_date),
  ('f5666666-0000-4000-8000-000000000001', 'f5555555-0000-4000-8000-000000000002', 'expired.pdf', 'machinery/m5/expired.pdf', current_date - 1),
  ('f5666666-0000-4000-8000-000000000002', 'f5555555-0000-4000-8000-000000000001', 'no-expiry.pdf', 'machinery/m5/no-expiry.pdf', null),
  ('f5666666-0000-4000-8000-000000000003', 'f5555555-0000-4000-8000-000000000001', 'expired-only.pdf', 'machinery/m5/expired-only.pdf', current_date - 1);

-- A valid document on an unselected machine and one of an unselected type
-- must not enter the manifest, even though both are active.
insert into public.machinery_documents (machine_id, machinery_document_type_id, file_name, file_path, file_size) values
  ('f5666666-0000-4000-8000-000000000004', 'f5555555-0000-4000-8000-000000000001', 'unselected-machine.pdf', 'machinery/m5/unselected-machine.pdf', 10),
  ('f5666666-0000-4000-8000-000000000001', 'f5555555-0000-4000-8000-000000000003', 'unselected-type.pdf', 'machinery/m5/unselected-type.pdf', 10);
update public.machinery_documents set file_size = 11 where file_path = 'machinery/m5/today.pdf';
update public.machinery_documents set file_size = 12 where file_path = 'machinery/m5/no-expiry.pdf';
update public.company_documents set file_size = 13 where file_path = 'm5/company/valid.pdf';
update public.worker_documents set file_size = 14 where file_path = 'm5/worker/valid.pdf';

set local role authenticated;
select set_config('request.jwt.claim.sub', 'f5111111-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"f5111111-0000-4000-8000-000000000001","role":"authenticated"}', true);

do $$
declare
  site_id uuid := 'f5222222-0000-4000-8000-000000000001';
  expiry timestamptz := now() + interval '1 day';
  none uuid[] := '{}'::uuid[];
  company_ids uuid[] := array['f5333333-0000-4000-8000-000000000002','f5333333-0000-4000-8000-000000000003']::uuid[];
  worker_types uuid[] := array['f5444444-0000-4000-8000-000000000011']::uuid[];
  worker_ids uuid[] := array['f5444444-0000-4000-8000-000000000012']::uuid[];
  machinery_types uuid[] := array['f5555555-0000-4000-8000-000000000001','f5555555-0000-4000-8000-000000000002']::uuid[];
  machine_ids uuid[] := array['f5666666-0000-4000-8000-000000000001','f5666666-0000-4000-8000-000000000002']::uuid[];
  cid uuid;
begin
  cid := public.create_document_collection(site_id, 'M5 attachments only', expiry,
    none, none, none, none, none, 1);
  if not exists (select from public.document_collections where id = cid and documents_count = 1)
    or exists (select from public.collection_company_documents where collection_id = cid)
    or exists (select from public.collection_workers where collection_id = cid)
    or exists (select from public.collection_worker_document_types where collection_id = cid)
    or exists (select from public.collection_machines where collection_id = cid)
    or exists (select from public.collection_machinery_document_types where collection_id = cid) then
    raise exception 'Attachment-only collection relationships/count incorrect';
  end if;
  insert into public.collection_uploaded_documents (document_collection_id,file_name,file_path,file_size)
    values (cid,'only.pdf','attachments/m5/only.pdf',15);
  perform set_config('m5.attachment_collection', cid::text, true);

  cid := public.create_document_collection(site_id, 'M5 machinery only', expiry,
    none, none, none, machinery_types, machine_ids, 0);
  perform set_config('m5.machinery_collection', cid::text, true);

  cid := public.create_document_collection(site_id, 'M5 mixed', expiry,
    company_ids, worker_types, worker_ids, machinery_types, machine_ids, 1);
  insert into public.collection_uploaded_documents (document_collection_id,file_name,file_path,file_size)
    values (cid,'mixed.pdf','attachments/m5/mixed.pdf',16);
  perform set_config('m5.mixed_collection', cid::text, true);
  insert into public.zip_jobs (collection_id) values (cid);

  -- An authenticated client (even an admin) cannot read raw paths via the
  -- server-only manifest function. Share callers must resolve a token first.
  begin
    perform public.get_collection_document_manifest(cid);
    raise exception 'Authenticated manifest access allowed';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.create_document_collection(site_id, 'M5 empty', expiry,
      none, none, none, none, none, 0);
    raise exception 'Empty collection created';
  exception when raise_exception then
    if sqlerrm <> 'COLLECTION_EMPTY' then raise; end if;
  end;
  if exists (select from public.document_collections where construction_site_id = site_id and name = 'M5 empty') then
    raise exception 'Empty collection persisted';
  end if;
end $$;

-- Regular users can follow existing ZIP progress but cannot enqueue jobs.
select set_config('request.jwt.claim.sub', 'f5111111-0000-4000-8000-000000000003', true);
select set_config('request.jwt.claims', '{"sub":"f5111111-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$
begin
  if not exists (select from public.zip_jobs where collection_id = current_setting('m5.mixed_collection')::uuid) then
    raise exception 'Regular user cannot read ZIP progress';
  end if;
  begin
    insert into public.zip_jobs (collection_id) values (current_setting('m5.mixed_collection')::uuid);
    raise exception 'Regular user can enqueue ZIP jobs';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
set local role service_role;
do $$
declare
  manifest jsonb;
  selected_paths text[];
  total_size bigint;
  owners integer;
begin
  manifest := public.get_collection_document_manifest(current_setting('m5.attachment_collection')::uuid);
  if jsonb_array_length(manifest) <> 1 or manifest->0->>'category' <> 'attachment'
     or manifest->0->>'file_name' <> 'only.pdf' then
    raise exception 'Attachment-only manifest incorrect: %', manifest;
  end if;

  manifest := public.get_collection_document_manifest(current_setting('m5.machinery_collection')::uuid);
  select count(distinct item->>'entity_id') into owners from jsonb_array_elements(manifest) item;
  if jsonb_array_length(manifest) <> 2 or owners <> 2
     or exists (select from jsonb_array_elements(manifest) item where item->>'category' <> 'machinery' or item->>'entity_name' <> 'M5 Same Machine') then
    raise exception 'Machinery-only manifest lost owner identity: %', manifest;
  end if;

  manifest := public.get_collection_document_manifest(current_setting('m5.mixed_collection')::uuid);
  select array_agg(item->>'file_path' order by item->>'file_path'),
    sum((item->>'file_size')::bigint)
    into selected_paths, total_size
  from jsonb_array_elements(manifest) item;
  if selected_paths is distinct from array[
    'attachments/m5/mixed.pdf','m5/company/valid.pdf','m5/worker/valid.pdf',
    'machinery/m5/no-expiry.pdf','machinery/m5/today.pdf'
  ]::text[] or total_size <> 66 then
    raise exception 'Mixed manifest paths/size incorrect: % / %', selected_paths, total_size;
  end if;

  if public.get_collection_document_manifest(gen_random_uuid()) <> '[]'::jsonb then
    raise exception 'Unknown collection returned a manifest';
  end if;
  update public.document_collections set expires_at = now() - interval '1 day'
    where id = current_setting('m5.attachment_collection')::uuid;
  if public.get_collection_document_manifest(current_setting('m5.attachment_collection')::uuid) <> '[]'::jsonb then
    raise exception 'Expired collection returned a manifest';
  end if;
end $$;

reset role;
set local role anon;
do $$
begin
  begin
    perform public.get_collection_document_manifest(current_setting('m5.mixed_collection')::uuid);
    raise exception 'Anonymous manifest access allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.get_active_company_documents('{}'::uuid[]);
    raise exception 'Anonymous legacy company RPC access allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.get_active_worker_documents('{}'::uuid[], '{}'::uuid[]);
    raise exception 'Anonymous legacy worker RPC access allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.zip_jobs (collection_id) values (current_setting('m5.mixed_collection')::uuid);
    raise exception 'Anonymous ZIP job insertion allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
\echo Machinery share and attachment-only acceptance tests passed (fixtures rolled back).
