-- Run as postgres against a migrated DEVELOPMENT database only.
-- All fixtures and assertions are isolated inside this transaction.
\set ON_ERROR_STOP on
begin;

-- Use the invitation mechanism already required by auth.users.
-- Keep the invitation insert separate so the auth trigger can see the rows.
create temporary table m4_accounts (
  id uuid primary key,
  role_name text not null,
  email text not null
) on commit drop;

insert into m4_accounts values
  ('f4111111-0000-4000-8000-000000000001', 'admin', 'm4-admin-' || gen_random_uuid() || '@example.invalid'),
  ('f4111111-0000-4000-8000-000000000002', 'super_admin', 'm4-super-admin-' || gen_random_uuid() || '@example.invalid'),
  ('f4111111-0000-4000-8000-000000000003', 'user', 'm4-user-' || gen_random_uuid() || '@example.invalid'),
  ('f4111111-0000-4000-8000-000000000004', 'roleless', 'm4-roleless-' || gen_random_uuid() || '@example.invalid');

insert into public.user_invitations (email, role_id, expires_at)
select a.email, r.id, now() + interval '1 day'
from m4_accounts a
left join public.roles r on r.name = a.role_name;

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
select id, email, '{}'::jsonb, '{}'::jsonb from m4_accounts;

insert into public.user_roles (user_id, role_id)
select a.id, r.id from m4_accounts a
join public.roles r on r.name = a.role_name;

insert into public.construction_sites (id, name)
values ('f4222222-0000-4000-8000-000000000001', 'M4 foundation test site f4222222');
insert into public.company_document_types (id, name) values
  ('f4333333-0000-4000-8000-000000000001', 'M4 Company f4333333');
insert into public.company_documents (id, company_document_type_id, file_name, file_path, expiration_date) values
  ('f4333333-0000-4000-8000-000000000002', 'f4333333-0000-4000-8000-000000000001', 'valid.pdf', 'm4/company/valid.pdf', null),
  ('f4333333-0000-4000-8000-000000000003', 'f4333333-0000-4000-8000-000000000001', 'expired.pdf', 'm4/company/expired.pdf', current_date - 1);
insert into public.worker_document_types (id, name) values
  ('f4444444-0000-4000-8000-000000000011', 'M4 Worker f4444444');
insert into public.workers (id, full_name, status) values
  ('f4444444-0000-4000-8000-000000000012', 'M4 Active Worker', 'active'),
  ('f4444444-0000-4000-8000-000000000013', 'M4 Laid Off Worker', 'laidOff'),
  ('f4444444-0000-4000-8000-000000000014', 'M4 Expired Worker', 'active');
insert into public.worker_documents (worker_id, worker_document_type_id, file_name, file_path, expiration_date) values
  ('f4444444-0000-4000-8000-000000000012', 'f4444444-0000-4000-8000-000000000011', 'valid.pdf', 'm4/worker/valid.pdf', null),
  ('f4444444-0000-4000-8000-000000000013', 'f4444444-0000-4000-8000-000000000011', 'laid-off.pdf', 'm4/worker/laid-off.pdf', null),
  ('f4444444-0000-4000-8000-000000000014', 'f4444444-0000-4000-8000-000000000011', 'expired.pdf', 'm4/worker/expired.pdf', current_date - 1);
insert into public.machinery_document_types (id, name) values
  ('f4555555-0000-4000-8000-000000000001', 'M4 Insurance f4555555'),
  ('f4555555-0000-4000-8000-000000000002', 'M4 Inspection f4555555'),
  ('f4555555-0000-4000-8000-000000000003', 'M4 Missing f4555555');
insert into public.machines (id, name) values
  ('f4666666-0000-4000-8000-000000000001', 'M4 Machine 1'),
  ('f4666666-0000-4000-8000-000000000002', 'M4 Machine 2'),
  ('f4666666-0000-4000-8000-000000000003', 'M4 Expired Machine'),
  ('f4666666-0000-4000-8000-000000000004', 'M4 Empty Machine');
insert into public.machinery_documents (machine_id, machinery_document_type_id, file_name, file_path, expiration_date) values
  ('f4666666-0000-4000-8000-000000000001', 'f4555555-0000-4000-8000-000000000001', 'today.pdf', 'machinery/m4/today.pdf', current_date),
  ('f4666666-0000-4000-8000-000000000001', 'f4555555-0000-4000-8000-000000000002', 'expired.pdf', 'machinery/m4/expired.pdf', current_date - 1),
  ('f4666666-0000-4000-8000-000000000002', 'f4555555-0000-4000-8000-000000000001', 'no-expiry.pdf', 'machinery/m4/no-expiry.pdf', null),
  ('f4666666-0000-4000-8000-000000000003', 'f4555555-0000-4000-8000-000000000001', 'expired-only.pdf', 'machinery/m4/expired-only.pdf', current_date - 1);

set local role authenticated;
select set_config('request.jwt.claim.sub', 'f4111111-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"f4111111-0000-4000-8000-000000000001","role":"authenticated"}', true);

do $$
declare
  site_id uuid := 'f4222222-0000-4000-8000-000000000001';
  expiry timestamptz := now() + interval '2 days';
  empty_ids uuid[] := '{}'::uuid[];
  company_ids uuid[] := array['f4333333-0000-4000-8000-000000000002','f4333333-0000-4000-8000-000000000003']::uuid[];
  worker_types uuid[] := array['f4444444-0000-4000-8000-000000000011']::uuid[];
  worker_ids uuid[] := array['f4444444-0000-4000-8000-000000000012']::uuid[];
  machinery_types uuid[] := array['f4555555-0000-4000-8000-000000000001','f4555555-0000-4000-8000-000000000002','f4555555-0000-4000-8000-000000000003']::uuid[];
  machine_ids uuid[] := array['f4666666-0000-4000-8000-000000000001','f4666666-0000-4000-8000-000000000002']::uuid[];
  cid uuid;
  collection_name text;
  cases jsonb;
  test_case jsonb;
  actual_detail text;
begin
  -- Missing and expired selections are allowed when each chosen machine
  -- has at least one valid document. Duplicate IDs must not double count.
  cid := public.create_document_collection(
    site_id, '  M4 machinery only  ', expiry,
    empty_ids, empty_ids, empty_ids,
    machinery_types || machinery_types[1], machine_ids || machine_ids[1], 0
  );
  select name into collection_name from public.document_collections where id = cid and documents_count = 2;
  if collection_name is distinct from 'M4 machinery only' then
    raise exception 'Machinery-only name/count incorrect';
  end if;
  if (select count(*) from public.collection_machinery_document_types where collection_id = cid) <> 3
     or (select count(*) from public.collection_machines where collection_id = cid) <> 2
     or exists (select from public.collection_company_documents where collection_id = cid)
     or exists (select from public.collection_workers where collection_id = cid)
     or exists (select from public.collection_worker_document_types where collection_id = cid) then
    raise exception 'Machinery-only relationships incorrect';
  end if;

  -- FK protects a selected machine/type; deleting the collection frees them.
  begin
    delete from public.machines where id = machine_ids[1];
    raise exception 'Selected machine deleted';
  exception when foreign_key_violation then null;
  end;
  begin
    delete from public.machinery_document_types where id = machinery_types[3];
    raise exception 'Selected missing type deleted';
  exception when foreign_key_violation then null;
  end;
  delete from public.document_collections where id = cid;
  if exists (select from public.collection_machines where collection_id = cid)
     or exists (select from public.collection_machinery_document_types where collection_id = cid) then
    raise exception 'Machinery collection relationships did not cascade';
  end if;

  cid := public.create_document_collection(
    site_id, 'M4 mixed', expiry, company_ids, worker_types, worker_ids, machinery_types, machine_ids, 2
  );
  -- 1 active company + 1 active worker + 2 active machinery + 2 attachments.
  if not exists (select from public.document_collections where id = cid and documents_count = 6 and share_token is not null and zip_status = 'idle')
     or (select count(*) from public.collection_company_documents where collection_id = cid) <> 2
     or (select count(*) from public.collection_worker_document_types where collection_id = cid) <> 1
     or (select count(*) from public.collection_workers where collection_id = cid) <> 1
     or (select count(*) from public.collection_machinery_document_types where collection_id = cid) <> 3
     or (select count(*) from public.collection_machines where collection_id = cid) <> 2
     or exists (select from public.collection_uploaded_documents where document_collection_id = cid) then
    raise exception 'Mixed collection count or relationship incorrect';
  end if;

  -- The existing browser attachment flow writes its real metadata afterward.
  insert into public.collection_uploaded_documents
    (document_collection_id, file_name, file_path, file_size)
  values
    (cid, 'a.pdf', 'attachments/m4/a.pdf', 20),
    (cid, 'b.pdf', 'attachments/m4/b.pdf', 30);
  if (select count(*) from public.collection_uploaded_documents where document_collection_id = cid) <> 2 then
    raise exception 'Existing attachment metadata flow failed';
  end if;

  cid := public.create_document_collection(site_id, 'M4 legacy', expiry,
    company_ids, worker_types, worker_ids, empty_ids, empty_ids, 0);
  if not exists (select from public.document_collections where id = cid and documents_count = 2)
     or exists (select from public.collection_machines where collection_id = cid)
     or exists (select from public.collection_machinery_document_types where collection_id = cid) then
    raise exception 'Legacy collection regression';
  end if;

  -- Exercise business errors without permitting any collection rows to survive.
  cases := jsonb_build_array(
    jsonb_build_object('error', 'COLLECTION_EMPTY', 'attachments', 1),
    jsonb_build_object('error', 'COLLECTION_INCOMPLETE_MACHINERY', 'types', machinery_types),
    jsonb_build_object('error', 'COLLECTION_INCOMPLETE_MACHINERY', 'machines', machine_ids),
    jsonb_build_object('error', 'COLLECTION_INCOMPLETE_WORKERS', 'worker_types', worker_types),
    jsonb_build_object('error', 'COLLECTION_NO_VALID_MACHINE_DOCUMENTS', 'types', array[machinery_types[2]], 'machines', array[machine_ids[1]], 'detail', 'M4 Machine 1'),
    jsonb_build_object('error', 'COLLECTION_NO_VALID_MACHINE_DOCUMENTS', 'types', machinery_types, 'machines', array['f4666666-0000-4000-8000-000000000003']::uuid[], 'detail', 'M4 Expired Machine'),
    jsonb_build_object('error', 'COLLECTION_NO_VALID_MACHINE_DOCUMENTS', 'types', machinery_types, 'machines', array['f4666666-0000-4000-8000-000000000004']::uuid[], 'detail', 'M4 Empty Machine'),
    jsonb_build_object('error', 'COLLECTION_SELECTION_CHANGED', 'types', machinery_types, 'machines', array[gen_random_uuid()]),
    jsonb_build_object('error', 'COLLECTION_SELECTION_CHANGED', 'types', machinery_types || gen_random_uuid(), 'machines', machine_ids),
    jsonb_build_object('error', 'COLLECTION_SELECTION_CHANGED', 'worker_types', worker_types, 'workers', array['f4444444-0000-4000-8000-000000000013']::uuid[]),
    jsonb_build_object('error', 'COLLECTION_NO_VALID_WORKER_DOCUMENTS', 'worker_types', worker_types, 'workers', array['f4444444-0000-4000-8000-000000000014']::uuid[], 'detail', 'M4 Expired Worker'),
    jsonb_build_object('error', 'COLLECTION_NO_VALID_COMPANY_DOCUMENTS', 'company', array[company_ids[2]]),
    jsonb_build_object('error', 'COLLECTION_INVALID_INPUT', 'attachments', -1)
  );

  for test_case in select value from jsonb_array_elements(cases) loop
    begin
      perform public.create_document_collection(
        site_id, 'M4 rejected', expiry,
        array(select value::uuid from jsonb_array_elements_text(test_case->'company')),
        array(select value::uuid from jsonb_array_elements_text(test_case->'worker_types')),
        array(select value::uuid from jsonb_array_elements_text(test_case->'workers')),
        array(select value::uuid from jsonb_array_elements_text(test_case->'types')),
        array(select value::uuid from jsonb_array_elements_text(test_case->'machines')),
        coalesce((test_case->>'attachments')::integer, 0)
      );
      raise exception 'Unexpected success: %', test_case;
    exception when raise_exception then
      if sqlerrm is distinct from test_case->>'error' then raise; end if;
      if test_case ? 'detail' then
        get stacked diagnostics actual_detail = PG_EXCEPTION_DETAIL;
        if actual_detail is distinct from test_case->>'detail' then
          raise exception 'Incorrect validation detail: %', actual_detail;
        end if;
      end if;
    end;
  end loop;
  if exists (select from public.document_collections where construction_site_id = site_id and name = 'M4 rejected') then
    raise exception 'Invalid collection persisted';
  end if;
end $$;

-- Cause a failure in the very last relationship insert, after the collection,
-- company, worker and machinery-type rows have already been written.
reset role;
alter table public.collection_machines add constraint m4_test_forced_failure
  check (machine_id <> 'f4666666-0000-4000-8000-000000000002') not valid;

set local role authenticated;
do $$
begin
  begin
    perform public.create_document_collection(
      'f4222222-0000-4000-8000-000000000001', 'M4 forced failure', now() + interval '1 day',
      array['f4333333-0000-4000-8000-000000000002']::uuid[],
      array['f4444444-0000-4000-8000-000000000011']::uuid[],
      array['f4444444-0000-4000-8000-000000000012']::uuid[],
      array['f4555555-0000-4000-8000-000000000001']::uuid[],
      array['f4666666-0000-4000-8000-000000000002']::uuid[], 0
    );
    raise exception 'Forced relationship failure did not occur';
  exception when check_violation then null;
  end;
  if exists (select from public.document_collections where name = 'M4 forced failure' and construction_site_id = 'f4222222-0000-4000-8000-000000000001') then
    raise exception 'Partial collection left after relationship failure';
  end if;
end $$;

reset role;
alter table public.collection_machines drop constraint m4_test_forced_failure;
set local role authenticated;

-- Super admin can create as well.
select set_config('request.jwt.claim.sub', 'f4111111-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"f4111111-0000-4000-8000-000000000002","role":"authenticated"}', true);
select public.create_document_collection(
  'f4222222-0000-4000-8000-000000000001', 'M4 super admin', now() + interval '1 day',
  '{}', '{}', '{}', array['f4555555-0000-4000-8000-000000000001']::uuid[],
  array['f4666666-0000-4000-8000-000000000001']::uuid[], 0
);

-- Regular/roleless authenticated users must be rejected before any write.
do $$
declare
  uid uuid;
begin
  foreach uid in array array['f4111111-0000-4000-8000-000000000003','f4111111-0000-4000-8000-000000000004']::uuid[] loop
    perform set_config('request.jwt.claim.sub', uid::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub',uid,'role','authenticated')::text, true);
    begin
      perform public.create_document_collection(
        'f4222222-0000-4000-8000-000000000001', 'M4 unauthorized', now() + interval '1 day',
        '{}', '{}', '{}', array['f4555555-0000-4000-8000-000000000001']::uuid[],
        array['f4666666-0000-4000-8000-000000000001']::uuid[], 0
      );
      raise exception 'Unauthorized collection created';
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;

reset role;
set local role anon;
do $$
begin
  begin
    perform public.create_document_collection(
      'f4222222-0000-4000-8000-000000000001', 'M4 anonymous', now() + interval '1 day',
      '{}','{}','{}','{}','{}',0
    );
    raise exception 'Anonymous RPC execution permitted';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
rollback;
\echo Machinery collection acceptance tests passed (fixtures rolled back).
