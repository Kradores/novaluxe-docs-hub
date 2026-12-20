-- Machinery catalog, documents and collection relationships.
-- Existing worker/company tables and collections are unchanged.
create table public.machinery_document_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  created_at timestamptz not null default now()
);

create unique index machinery_document_types_name_unique
  on public.machinery_document_types (lower(name));

create table public.machines (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  created_at timestamptz not null default now()
);

create index idx_machines_name on public.machines (name);

create table public.machinery_documents (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references public.machines(id) on delete cascade,
  machinery_document_type_id uuid not null
    references public.machinery_document_types(id) on delete restrict,
  file_name text not null,
  file_path text not null unique,
  file_type text,
  file_size bigint not null default 0 check (file_size >= 0),
  expiration_date date,
  created_at timestamptz not null default now(),
  unique (machine_id, machinery_document_type_id)
);

-- The composite unique index already covers machine_id.
create index idx_machinery_documents_type
  on public.machinery_documents (machinery_document_type_id);

create table public.collection_machinery_document_types (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null
    references public.document_collections(id) on delete cascade,
  machinery_document_type_id uuid not null
    references public.machinery_document_types(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (collection_id, machinery_document_type_id)
);

create index idx_collection_machinery_doc_types_type
  on public.collection_machinery_document_types (machinery_document_type_id);

create table public.collection_machines (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null
    references public.document_collections(id) on delete cascade,
  machine_id uuid not null references public.machines(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (collection_id, machine_id)
);

create index idx_collection_machines_machine
  on public.collection_machines (machine_id);

-- RLS and explicit privileges. Do not inherit broad default grants (e.g. TRUNCATE).

alter table public.machinery_document_types enable row level security;

revoke all on table public.machinery_document_types from public, anon, authenticated;
grant select, insert, update, delete on table public.machinery_document_types
  to authenticated, service_role;

create policy "machinery_document_types_select_all_roles"
on public.machinery_document_types
for select
to authenticated
using (
  public.has_role('super_admin')
  or public.has_role('admin')
  or public.has_role('user')
);

create policy "machinery_document_types_all_admins"
on public.machinery_document_types
for all
to authenticated
using (public.has_role('admin') or public.has_role('super_admin'))
with check (public.has_role('admin') or public.has_role('super_admin'));

alter table public.machines enable row level security;

revoke all on table public.machines from public, anon, authenticated;
grant select, insert, update, delete on table public.machines
  to authenticated, service_role;

create policy "machines_select_all_roles"
on public.machines
for select
to authenticated
using (
  public.has_role('super_admin')
  or public.has_role('admin')
  or public.has_role('user')
);

create policy "machines_all_admins"
on public.machines
for all
to authenticated
using (public.has_role('admin') or public.has_role('super_admin'))
with check (public.has_role('admin') or public.has_role('super_admin'));

alter table public.machinery_documents enable row level security;

revoke all on table public.machinery_documents from public, anon, authenticated;
grant select, insert, update, delete on table public.machinery_documents
  to authenticated, service_role;

create policy "machinery_documents_select_all_roles"
on public.machinery_documents
for select
to authenticated
using (
  public.has_role('super_admin')
  or public.has_role('admin')
  or public.has_role('user')
);

create policy "machinery_documents_all_admins"
on public.machinery_documents
for all
to authenticated
using (public.has_role('admin') or public.has_role('super_admin'))
with check (public.has_role('admin') or public.has_role('super_admin'));

alter table public.collection_machinery_document_types enable row level security;

revoke all on table public.collection_machinery_document_types from public, anon, authenticated;
grant select, insert, update, delete on table public.collection_machinery_document_types
  to authenticated, service_role;

create policy "collection_machinery_document_types_select_all_roles"
on public.collection_machinery_document_types
for select
to authenticated
using (
  public.has_role('super_admin')
  or public.has_role('admin')
  or public.has_role('user')
);

create policy "collection_machinery_document_types_all_admins"
on public.collection_machinery_document_types
for all
to authenticated
using (public.has_role('admin') or public.has_role('super_admin'))
with check (public.has_role('admin') or public.has_role('super_admin'));

alter table public.collection_machines enable row level security;

revoke all on table public.collection_machines from public, anon, authenticated;
grant select, insert, update, delete on table public.collection_machines
  to authenticated, service_role;

create policy "collection_machines_select_all_roles"
on public.collection_machines
for select
to authenticated
using (
  public.has_role('super_admin')
  or public.has_role('admin')
  or public.has_role('user')
);

create policy "collection_machines_all_admins"
on public.collection_machines
for all
to authenticated
using (public.has_role('admin') or public.has_role('super_admin'))
with check (public.has_role('admin') or public.has_role('super_admin'));

-- Reuse the existing audit function, including cascaded document deletes.

create trigger audit_delete_machinery_document_types
before delete on public.machinery_document_types
for each row
execute function public.audit_delete();

create trigger audit_delete_machines
before delete on public.machines
for each row
execute function public.audit_delete();

create trigger audit_delete_machinery_documents
before delete on public.machinery_documents
for each row
execute function public.audit_delete();

-- Stable, calendar-date validity: a document remains valid on expiration_date.
-- Invoker privileges preserve RLS for authenticated callers; the ZIP worker
-- can use its existing service-role client. Anonymous calls are not permitted.
create function public.get_active_machinery_documents(
  machine_ids uuid[],
  machinery_document_type_ids uuid[]
)
returns table (
  id uuid,
  machine_id uuid,
  machine_name text,
  document_type_name text,
  file_name text,
  file_path text,
  file_size bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    md.id,
    md.machine_id,
    m.name as machine_name,
    mdt.name as document_type_name,
    md.file_name,
    md.file_path,
    md.file_size
  from public.machinery_documents md
  join public.machines m on m.id = md.machine_id
  join public.machinery_document_types mdt
    on mdt.id = md.machinery_document_type_id
  where md.machine_id = any(machine_ids)
    and md.machinery_document_type_id = any(machinery_document_type_ids)
    and (md.expiration_date is null or md.expiration_date >= current_date)
  order by m.name, m.id, mdt.name, md.created_at, md.id;
$$;

revoke all on function public.get_active_machinery_documents(uuid[], uuid[])
  from public, anon, authenticated;
grant execute on function public.get_active_machinery_documents(uuid[], uuid[])
  to authenticated, service_role;
