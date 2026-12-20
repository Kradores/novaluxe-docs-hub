-- Run as postgres against a migrated DEVELOPMENT database only.
-- All fixtures and assertions are isolated inside this transaction.
\set ON_ERROR_STOP on
begin;

-- Use the invitation mechanism already required by auth.users.
-- Keep the invitation insert separate so the auth trigger can see the rows.
create temporary table m1_accounts (
  id uuid primary key,
  role_name text not null,
  email text not null
) on commit drop;

insert into m1_accounts values
  ('f1111111-0000-4000-8000-000000000001', 'admin', 'm1-admin-' || gen_random_uuid() || '@example.invalid'),
  ('f1111111-0000-4000-8000-000000000002', 'super_admin', 'm1-super-admin-' || gen_random_uuid() || '@example.invalid'),
  ('f1111111-0000-4000-8000-000000000003', 'user', 'm1-user-' || gen_random_uuid() || '@example.invalid'),
  ('f1111111-0000-4000-8000-000000000004', 'roleless', 'm1-roleless-' || gen_random_uuid() || '@example.invalid');

insert into public.user_invitations (email, role_id, expires_at)
select a.email, r.id, now() + interval '1 day'
from m1_accounts a
left join public.roles r on r.name = a.role_name;

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
select id, email, '{}'::jsonb, '{}'::jsonb from m1_accounts;

insert into public.user_roles (user_id, role_id)
select a.id, r.id from m1_accounts a
join public.roles r on r.name = a.role_name;

insert into public.construction_sites (id, name)
values ('f2222222-0000-4000-8000-000000000001', 'M1 foundation test site f2222222');
insert into public.document_collections (id, construction_site_id, name, share_token, expires_at, documents_count)
values ('f3333333-0000-4000-8000-000000000001', 'f2222222-0000-4000-8000-000000000001',
  'M1 foundation test collection', gen_random_uuid(), now() + interval '1 day', 3);

set local role authenticated;
select set_config('request.jwt.claim.sub', 'f1111111-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"f1111111-0000-4000-8000-000000000001","role":"authenticated"}', true);

-- Admin CRUD and shared types on different machines.
insert into public.machinery_document_types (id, name) values
  ('f4444444-0000-4000-8000-000000000001', 'M1 Insurance f4444444'),
  ('f4444444-0000-4000-8000-000000000002', 'M1 Inspection f4444444'),
  ('f4444444-0000-4000-8000-000000000003', 'M1 Manual f4444444'),
  ('f4444444-0000-4000-8000-000000000004', 'M1 Spare f4444444');

insert into public.machines (id, name) values
  ('f5555555-0000-4000-8000-000000000001', 'M1 Machine'),
  ('f5555555-0000-4000-8000-000000000002', 'M1 Machine'),
  ('f5555555-0000-4000-8000-000000000003', 'M1 Unselected');

insert into public.machinery_documents (id, machine_id, machinery_document_type_id, file_name, file_path, file_size, expiration_date)
values
  ('f6666666-0000-4000-8000-000000000001', 'f5555555-0000-4000-8000-000000000001', 'f4444444-0000-4000-8000-000000000001', 'today.pdf', 'machinery/m1/today.pdf', 100, current_date),
  ('f6666666-0000-4000-8000-000000000002', 'f5555555-0000-4000-8000-000000000001', 'f4444444-0000-4000-8000-000000000002', 'expired.pdf', 'machinery/m1/expired.pdf', 100, current_date - 1),
  ('f6666666-0000-4000-8000-000000000003', 'f5555555-0000-4000-8000-000000000002', 'f4444444-0000-4000-8000-000000000001', 'no-expiration.pdf', 'machinery/m1/no-expiration.pdf', 100, null),
  ('f6666666-0000-4000-8000-000000000004', 'f5555555-0000-4000-8000-000000000002', 'f4444444-0000-4000-8000-000000000003', 'unselected-type.pdf', 'machinery/m1/unselected-type.pdf', 100, current_date + 1),
  ('f6666666-0000-4000-8000-000000000005', 'f5555555-0000-4000-8000-000000000003', 'f4444444-0000-4000-8000-000000000001', 'unselected-machine.pdf', 'machinery/m1/unselected-machine.pdf', 100, null);

insert into public.collection_machines (collection_id, machine_id) values
  ('f3333333-0000-4000-8000-000000000001', 'f5555555-0000-4000-8000-000000000001'),
  ('f3333333-0000-4000-8000-000000000001', 'f5555555-0000-4000-8000-000000000002');
insert into public.collection_machinery_document_types (collection_id, machinery_document_type_id) values
  ('f3333333-0000-4000-8000-000000000001', 'f4444444-0000-4000-8000-000000000001'),
  ('f3333333-0000-4000-8000-000000000001', 'f4444444-0000-4000-8000-000000000002'),
  ('f3333333-0000-4000-8000-000000000001', 'f4444444-0000-4000-8000-000000000004');

do $$
declare
  selected_machines uuid[] := array['f5555555-0000-4000-8000-000000000001','f5555555-0000-4000-8000-000000000002']::uuid[];
  selected_types uuid[] := array['f4444444-0000-4000-8000-000000000001','f4444444-0000-4000-8000-000000000002']::uuid[];
  result_ids uuid[];
begin
  begin
    insert into public.machinery_document_types (name) values ('m1 insurance f4444444');
    raise exception 'Duplicate case-insensitive type accepted';
  exception when unique_violation then null;
  end;

  begin
    insert into public.machines (name) values ('  ');
    raise exception 'Blank machine name accepted';
  exception when check_violation then null;
  end;

  begin
    insert into public.machinery_documents (machine_id, machinery_document_type_id, file_name, file_path)
    values (selected_machines[1], selected_types[1], 'duplicate.pdf', 'machinery/m1/duplicate.pdf');
    raise exception 'Duplicate machine/type accepted';
  exception when unique_violation then null;
  end;

  begin
    insert into public.machinery_documents (machine_id, machinery_document_type_id, file_name, file_path)
    values (selected_machines[1], gen_random_uuid(), 'invalid.pdf', 'machinery/m1/invalid.pdf');
    raise exception 'Nonexistent type accepted';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.collection_machines (collection_id, machine_id)
    values ('f3333333-0000-4000-8000-000000000001', selected_machines[1]);
    raise exception 'Duplicate collection machine accepted';
  exception when unique_violation then null;
  end;

  begin
    insert into public.collection_machinery_document_types (collection_id, machinery_document_type_id)
    values ('f3333333-0000-4000-8000-000000000001', selected_types[1]);
    raise exception 'Duplicate collection type accepted';
  exception when unique_violation then null;
  end;

  begin
    delete from public.machinery_document_types where id = selected_types[1];
    raise exception 'Referenced type deleted';
  exception when foreign_key_violation then null;
  end;

  begin
    delete from public.machinery_document_types where id = 'f4444444-0000-4000-8000-000000000004';
    raise exception 'Collection-only type deleted';
  exception when foreign_key_violation then null;
  end;

  begin
    delete from public.machines where id = selected_machines[1];
    raise exception 'Collection machine deleted';
  exception when foreign_key_violation then null;
  end;

  select array_agg(id order by id) into result_ids
  from public.get_active_machinery_documents(selected_machines, selected_types);
  if result_ids is distinct from array['f6666666-0000-4000-8000-000000000001','f6666666-0000-4000-8000-000000000003']::uuid[] then
    raise exception 'Incorrect RPC selection: %', result_ids;
  end if;

  if exists (select from public.get_active_machinery_documents('{}'::uuid[], selected_types)) then
    raise exception 'Empty selection returned documents';
  end if;
end $$;

-- Regular user can read but cannot mutate.
select set_config('request.jwt.claim.sub', 'f1111111-0000-4000-8000-000000000003', true);
select set_config('request.jwt.claims', '{"sub":"f1111111-0000-4000-8000-000000000003","role":"authenticated"}', true);

do $$
declare
  target text;
  changed integer;
  fixture_filter text;
begin
  foreach target in array array['machinery_document_types','machines','machinery_documents','collection_machinery_document_types','collection_machines']
  loop
    fixture_filter := case target
      when 'machinery_document_types' then 'id = ''f4444444-0000-4000-8000-000000000001'''
      when 'machines' then 'id = ''f5555555-0000-4000-8000-000000000001'''
      when 'machinery_documents' then 'id = ''f6666666-0000-4000-8000-000000000001'''
      else 'collection_id = ''f3333333-0000-4000-8000-000000000001'''
    end;
    execute format('select count(*) from public.%I where %s', target, fixture_filter) into changed;
    if changed = 0 then raise exception 'User cannot read %', target; end if;
    execute format('update public.%I set created_at = created_at where %s', target, fixture_filter);
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'User can update %', target; end if;
    -- No privileges for destructive DDL/TRUNCATE (including via default grants).
    if has_table_privilege('authenticated', 'public.' || target, 'TRUNCATE') then
      raise exception 'Authenticated has TRUNCATE on %', target;
    end if;
  end loop;

  begin
    insert into public.machines (name) values ('M1 unauthorized machine');
    raise exception 'User insert succeeded';
  exception when insufficient_privilege then null;
  end;
  update public.machines set name = 'unauthorized' where id = 'f5555555-0000-4000-8000-000000000001';
  if found then raise exception 'User update succeeded'; end if;
  delete from public.machinery_documents where id = 'f6666666-0000-4000-8000-000000000001';
  if found then raise exception 'User delete succeeded'; end if;
end $$;

-- Roleless authenticated identities cannot read through the RPC or tables.
select set_config('request.jwt.claim.sub', 'f1111111-0000-4000-8000-000000000004', true);
select set_config('request.jwt.claims', '{"sub":"f1111111-0000-4000-8000-000000000004","role":"authenticated"}', true);
do $$
begin
  if exists (select from public.machines) then raise exception 'Roleless identity read machines'; end if;
  if exists (
    select from public.get_active_machinery_documents(
      array['f5555555-0000-4000-8000-000000000001']::uuid[],
      array['f4444444-0000-4000-8000-000000000001']::uuid[]
    )
  ) then raise exception 'Roleless identity read RPC'; end if;
end $$;

reset role;
set local role anon;
do $$
begin
  begin
    perform * from public.get_active_machinery_documents('{}'::uuid[], '{}'::uuid[]);
    raise exception 'Anonymous RPC execution allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.machinery_documents;
    raise exception 'Anonymous table read allowed';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
set local role service_role;
do $$
begin
  if not exists (
    select from public.get_active_machinery_documents(
      array['f5555555-0000-4000-8000-000000000001']::uuid[],
      array['f4444444-0000-4000-8000-000000000001']::uuid[]
    )
  ) then raise exception 'Service role cannot use RPC'; end if;
end $$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'f1111111-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"f1111111-0000-4000-8000-000000000002","role":"authenticated"}', true);

-- Super admin is allowed to delete a machine not selected by any collection.
delete from public.machines where id = 'f5555555-0000-4000-8000-000000000003';

reset role;
do $$
begin
  if exists (select from public.machinery_documents where id = 'f6666666-0000-4000-8000-000000000005') then
    raise exception 'Machine delete did not cascade to documents';
  end if;
  if not exists (
    select from public.audit_logs
    where table_name = 'machinery_documents'
      and record_id = 'f6666666-0000-4000-8000-000000000005'
      and action = 'DELETE'
      and performed_by = 'f1111111-0000-4000-8000-000000000002'
  ) then raise exception 'Cascaded deletion was not audited'; end if;
end $$;

delete from public.document_collections where id = 'f3333333-0000-4000-8000-000000000001';
do $$
begin
  if exists (select from public.collection_machines where collection_id = 'f3333333-0000-4000-8000-000000000001')
     or exists (select from public.collection_machinery_document_types where collection_id = 'f3333333-0000-4000-8000-000000000001') then
    raise exception 'Collection deletion did not cascade';
  end if;
end $$;

rollback;
\echo Machinery foundation acceptance tests passed (fixtures rolled back).
