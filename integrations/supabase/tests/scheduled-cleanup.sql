\set ON_ERROR_STOP on
-- DEVELOPMENT ONLY. Every fixture and queued HTTP request is rolled back.
-- pg_net does not dispatch requests until commit. Never run on production.
begin;
-- Validate that the ZIP cleanup metadata update matches the database schema.
set local role service_role;

update public.document_collections
set zip_status = 'idle',
    zip_path = null,
    zip_generated_at = null,
    zip_size = null
where false;

reset role;

do $$
declare
  v_sig text;
  v_role text;
  v_job record;
begin
  foreach v_sig in array array[
    'public.manage_vault_secret(text,text,text)',
    'public.enqueue_cleanup_job(text)',
    'public.consume_cleanup_token(text,text)',
    'public.finish_cleanup_request(uuid,boolean,boolean)',
    'public.cleanup_expired_collections()'
  ] loop
    foreach v_role in array array['anon','authenticated'] loop
      if has_function_privilege(v_role, v_sig, 'EXECUTE') then
        raise exception 'Unexpected execute grant: % %', v_role, v_sig;
      end if;
    end loop;
  end loop;

  if not has_function_privilege('service_role','public.manage_vault_secret(text,text,text)','EXECUTE')
    or not has_function_privilege('service_role','public.consume_cleanup_token(text,text)','EXECUTE')
    or not has_function_privilege('service_role','public.finish_cleanup_request(uuid,boolean,boolean)','EXECUTE')
    or has_function_privilege('service_role','public.enqueue_cleanup_job(text)','EXECUTE') then
    raise exception 'Incorrect trusted role grants';
  end if;
  if has_schema_privilege('anon','cleanup_internal','USAGE')
    or has_schema_privilege('authenticated','cleanup_internal','USAGE')
    or has_schema_privilege('service_role','cleanup_internal','USAGE') then
    raise exception 'Private audit schema is exposed';
  end if;

  for v_job in select jobname, command, active, schedule, username from cron.job
    where jobname in ('cleanup-expired-zips','cleanup-orphaned-files','cleanup-invites')
  loop
    if v_job.active or v_job.username <> 'postgres'
      or v_job.command <> format('select public.enqueue_cleanup_job(%L);', v_job.jobname)
      or v_job.schedule <> (case v_job.jobname
        when 'cleanup-expired-zips' then '0 2 * * *'
        when 'cleanup-orphaned-files' then '0 1 * * *'
        when 'cleanup-invites' then '0 4 * * *' end) then
      raise exception 'Incorrect job configuration: %', v_job.jobname;
    end if;
  end loop;
  if (select count(*) from cron.job where jobname in
    ('cleanup-expired-zips','cleanup-orphaned-files','cleanup-invites')) <> 3 then
    raise exception 'Missing cleanup jobs';
  end if;
end;
$$;

-- Verify the service-role RPC can update a Vault value and description without
-- renaming the secret. Use a unique temporary fixture name.
select set_config('cleanup_test.vault_name', 'cleanup_test_' || gen_random_uuid()::text, true);
set local role service_role;
do $$
declare
  v_name text := current_setting('cleanup_test.vault_name');
begin
  if public.manage_vault_secret(v_name, 'test-one', 'first description') <> 'created' then
    raise exception 'Vault create result incorrect';
  end if;
  if public.manage_vault_secret(v_name, 'test-two', 'second description') <> 'updated' then
    raise exception 'Vault update result incorrect';
  end if;
end;
$$;
reset role;
do $$ begin
  if not exists (select 1 from vault.decrypted_secrets
    where name = current_setting('cleanup_test.vault_name')
      and decrypted_secret = 'test-two' and description = 'second description') then
    raise exception 'Vault update lost name, secret, or description';
  end if;
end $$;

-- Temporarily replace development credentials inside the rollback transaction.
-- Fake JWTs deliberately have no valid signature; only claim/role checks are
-- exercised here. The HTTP queue will never commit.
delete from vault.secrets where name in ('kong_url','anon_key');

do $$
begin
  begin
    perform public.enqueue_cleanup_job('cleanup-orphaned-files');
    raise exception 'Missing secrets were accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.enqueue_cleanup_job('hello');
    raise exception 'Unapproved endpoint was accepted';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

select public.manage_vault_secret('kong_url', 'http://not-the-internal-gateway.invalid', 'fixture');
select public.manage_vault_secret('anon_key', 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.dGVzdA', 'fixture');
do $$ begin
  begin
    perform public.enqueue_cleanup_job('cleanup-orphaned-files');
    raise exception 'External gateway was accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;
select public.manage_vault_secret('kong_url', 'http://kong:8000', 'fixture');
select public.manage_vault_secret('anon_key', 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.dGVzdA', 'fixture');
do $$ begin
  begin
    perform public.enqueue_cleanup_job('cleanup-orphaned-files');
    raise exception 'Service-role key was accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;
select public.manage_vault_secret('anon_key', 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.dGVzdA', 'fixture');

do $$
declare
  v_http_id bigint;
  v_token text;
  v_request uuid;
  v_queue record;
  v_audit record;
begin
  v_http_id := public.enqueue_cleanup_job('cleanup-orphaned-files');
  select url, method, headers, timeout_milliseconds into strict v_queue
  from net.http_request_queue where id = v_http_id;
  v_token := v_queue.headers->>'x-cleanup-token';

  if v_queue.url <> 'http://kong:8000/functions/v1/cleanup-orphaned-files'
    or v_queue.method <> 'POST'
    or v_queue.timeout_milliseconds <> 60000
    or v_queue.headers->>'Authorization' <> 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.dGVzdA'
    or v_token is null or v_token !~ '^[0-9a-f]{64}$' then
    raise exception 'Unexpected HTTP request';
  end if;

  if not exists (select 1 from cleanup_internal.requests
    where http_request_id = v_http_id and token_hash = sha256(convert_to(v_token,'UTF8'))
    and consumed_at is null and expires_at > now()) then
    raise exception 'Expected hashed token and audit row';
  end if;

  if public.consume_cleanup_token('cleanup-invites', v_token) is not null
    or public.consume_cleanup_token('cleanup-orphaned-files', 'wrong') is not null then
    raise exception 'Invalid or cross-function token accepted';
  end if;

  select public.consume_cleanup_token('cleanup-orphaned-files', v_token) into v_request;
  if v_request is null then raise exception 'Valid token denied'; end if;
  if public.consume_cleanup_token('cleanup-orphaned-files', v_token) is not null then
    raise exception 'Replay accepted';
  end if;
  if not public.finish_cleanup_request(v_request, true, true) then
    raise exception 'Completion denied';
  end if;
  if public.finish_cleanup_request(v_request, false, false) then
    raise exception 'Completion could be overwritten';
  end if;
  select * into strict v_audit from cleanup_internal.requests where id = v_request;
  if v_audit.consumed_at is null or v_audit.completed_at is null
    or v_audit.succeeded is distinct from true or v_audit.dry_run is distinct from true then
    raise exception 'Incorrect recorded execution outcome';
  end if;

  v_http_id := public.enqueue_cleanup_job('cleanup-invites');
  select headers->>'x-cleanup-token' into strict v_token from net.http_request_queue where id = v_http_id;
  update cleanup_internal.requests set created_at = clock_timestamp() - interval '10 minutes',
    expires_at = clock_timestamp() - interval '5 minutes' where http_request_id = v_http_id;
  if public.consume_cleanup_token('cleanup-invites', v_token) is not null then
    raise exception 'Expired token accepted';
  end if;
  if public.finish_cleanup_request((select id from cleanup_internal.requests where http_request_id = v_http_id), true, false) then
    raise exception 'Unconsumed request completed';
  end if;
end;
$$;

rollback;
\echo 'Scheduled cleanup acceptance tests passed (fixtures and HTTP queue rolled back).'
