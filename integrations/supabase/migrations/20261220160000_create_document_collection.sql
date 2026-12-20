-- Create the collection and all five selection relationships atomically.
-- Attachment files/metadata continue to be uploaded separately by the client.
create function public.create_document_collection(
  p_site_id uuid,
  p_name text,
  p_expires_at timestamptz,
  p_company_document_ids uuid[],
  p_worker_document_type_ids uuid[],
  p_worker_ids uuid[],
  p_machinery_document_type_ids uuid[],
  p_machine_ids uuid[],
  p_attachments_count integer
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_collection_id uuid;
  company_count bigint;
  worker_count bigint;
  machinery_count bigint;
  invalid_name text;
begin
  if not (public.has_role('admin') or public.has_role('super_admin')) then
    raise exception using errcode = '42501', message = 'COLLECTION_FORBIDDEN';
  end if;

  if p_site_id is null or p_name is null or btrim(p_name) = ''
     or p_expires_at is null or not isfinite(p_expires_at) or p_expires_at <= now()
     or p_attachments_count is null or p_attachments_count < 0
     or p_company_document_ids is null or p_worker_document_type_ids is null
     or p_worker_ids is null or p_machinery_document_type_ids is null or p_machine_ids is null
     or array_position(p_company_document_ids, null) is not null
     or array_position(p_worker_document_type_ids, null) is not null
     or array_position(p_worker_ids, null) is not null
     or array_position(p_machinery_document_type_ids, null) is not null
     or array_position(p_machine_ids, null) is not null then
    raise exception 'COLLECTION_INVALID_INPUT';
  end if;

  -- Normalize duplicates before validation, counting and inserting.
  p_company_document_ids := array(select distinct unnest(p_company_document_ids));
  p_worker_document_type_ids := array(select distinct unnest(p_worker_document_type_ids));
  p_worker_ids := array(select distinct unnest(p_worker_ids));
  p_machinery_document_type_ids := array(select distinct unnest(p_machinery_document_type_ids));
  p_machine_ids := array(select distinct unnest(p_machine_ids));

  if (cardinality(p_worker_document_type_ids) = 0) <> (cardinality(p_worker_ids) = 0) then
    raise exception 'COLLECTION_INCOMPLETE_WORKERS';
  end if;
  if (cardinality(p_machinery_document_type_ids) = 0) <> (cardinality(p_machine_ids) = 0) then
    raise exception 'COLLECTION_INCOMPLETE_MACHINERY';
  end if;
  -- Preserve the existing requirement to select catalog documents, not only attachments.
  if cardinality(p_company_document_ids) + cardinality(p_worker_ids) + cardinality(p_machine_ids) = 0 then
    raise exception 'COLLECTION_EMPTY';
  end if;

  -- Recheck every selected ID, including types for which a document is missing.
  if not exists (select from public.construction_sites where id = p_site_id)
     or (select count(*) from public.company_documents where id = any(p_company_document_ids))
        <> cardinality(p_company_document_ids)
     or (select count(*) from public.worker_document_types where id = any(p_worker_document_type_ids))
        <> cardinality(p_worker_document_type_ids)
     or (select count(*) from public.workers where id = any(p_worker_ids) and status = 'active')
        <> cardinality(p_worker_ids)
     or (select count(*) from public.machinery_document_types where id = any(p_machinery_document_type_ids))
        <> cardinality(p_machinery_document_type_ids)
     or (select count(*) from public.machines where id = any(p_machine_ids))
        <> cardinality(p_machine_ids) then
    raise exception 'COLLECTION_SELECTION_CHANGED';
  end if;

  -- Preserve the existing company/worker validity rules used by their ZIP RPCs.
  select count(*) into company_count
  from public.company_documents cd
  where cd.id = any(p_company_document_ids)
    and (cd.expiration_date is null or cd.expiration_date >= now());

  if cardinality(p_company_document_ids) > 0 and company_count = 0 then
    raise exception 'COLLECTION_NO_VALID_COMPANY_DOCUMENTS';
  end if;

  select w.full_name into invalid_name
  from public.workers w
  where w.id = any(p_worker_ids)
    and not exists (
      select from public.worker_documents wd
      where wd.worker_id = w.id
        and wd.worker_document_type_id = any(p_worker_document_type_ids)
        and (wd.expiration_date is null or wd.expiration_date >= now())
    )
  order by w.full_name, w.id
  limit 1;

  if found then
    raise exception using message = 'COLLECTION_NO_VALID_WORKER_DOCUMENTS', detail = invalid_name;
  end if;

  select count(*) into worker_count
  from public.worker_documents wd
  where wd.worker_id = any(p_worker_ids)
    and wd.worker_document_type_id = any(p_worker_document_type_ids)
    and (wd.expiration_date is null or wd.expiration_date >= now());

  -- M1 defines machinery validity as inclusive of the expiration calendar date.
  select m.name into invalid_name
  from public.machines m
  where m.id = any(p_machine_ids)
    and not exists (
      select from public.machinery_documents md
      where md.machine_id = m.id
        and md.machinery_document_type_id = any(p_machinery_document_type_ids)
        and (md.expiration_date is null or md.expiration_date >= current_date)
    )
  order by m.name, m.id
  limit 1;

  if found then
    raise exception using message = 'COLLECTION_NO_VALID_MACHINE_DOCUMENTS', detail = invalid_name;
  end if;

  select count(*) into machinery_count
  from public.get_active_machinery_documents(p_machine_ids, p_machinery_document_type_ids);

  insert into public.document_collections (
    construction_site_id, name, expires_at, share_token, documents_count
  ) values (
    p_site_id, btrim(p_name), p_expires_at, gen_random_uuid(),
    company_count + worker_count + machinery_count + p_attachments_count
  ) returning id into new_collection_id;

  insert into public.collection_company_documents (collection_id, company_document_id)
  select new_collection_id, id from unnest(p_company_document_ids) as ids(id);

  insert into public.collection_worker_document_types (collection_id, worker_document_type_id)
  select new_collection_id, id from unnest(p_worker_document_type_ids) as ids(id);

  insert into public.collection_workers (collection_id, worker_id)
  select new_collection_id, id from unnest(p_worker_ids) as ids(id);

  insert into public.collection_machinery_document_types (collection_id, machinery_document_type_id)
  select new_collection_id, id from unnest(p_machinery_document_type_ids) as ids(id);

  insert into public.collection_machines (collection_id, machine_id)
  select new_collection_id, id from unnest(p_machine_ids) as ids(id);

  return new_collection_id;
end;
$$;

revoke all on function public.create_document_collection(
  uuid, text, timestamptz, uuid[], uuid[], uuid[], uuid[], uuid[], integer
) from public, anon, authenticated, service_role;

grant execute on function public.create_document_collection(
  uuid, text, timestamptz, uuid[], uuid[], uuid[], uuid[], uuid[], integer
) to authenticated;
