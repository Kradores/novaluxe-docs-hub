-- Keep the applied migration history intact. Repair the existing Vault RPC and
-- make scheduled cleanup requests short-lived, endpoint-bound and single-use.
create or replace function public.manage_vault_secret(
  secret_name text,
  secret_value text,
  secret_description text default ''
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing_id uuid;
begin
  if secret_name is null or btrim(secret_name) = ''
    or secret_value is null or btrim(secret_value) = '' then
    raise exception 'Vault secret name and value are required' using errcode = '22023';
  end if;

  select id into existing_id from vault.secrets where name = secret_name;

  if existing_id is not null then
    -- update_secret(id, new_secret, new_name, new_description)
    perform vault.update_secret(existing_id, secret_value, secret_name, secret_description);
    return 'updated';
  end if;

  perform vault.create_secret(secret_value, secret_name, secret_description);
  return 'created';
end;
$$;

revoke all on function public.manage_vault_secret(text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.manage_vault_secret(text, text, text) to service_role;

-- The existing SQL-only expired-collection cron job also uses a definer RPC.
-- Its scheduler and trusted server retain access; browser roles do not.
revoke all on function public.cleanup_expired_collections() from public, anon, authenticated;
grant execute on function public.cleanup_expired_collections() to postgres, service_role;
alter function public.cleanup_expired_collections() set search_path = '';

create schema cleanup_internal;
revoke all on schema cleanup_internal from public, anon, authenticated, service_role;

-- No raw authorization tokens are persisted here. pg_net's transient queue
-- contains the token, so it authorizes only this one intended cleanup request.
create table cleanup_internal.requests (
  id uuid primary key default gen_random_uuid(),
  function_name text not null check (function_name in (
    'cleanup-orphaned-files', 'cleanup-expired-zips', 'cleanup-invites'
  )),
  token_hash bytea not null unique,
  http_request_id bigint not null,
  created_at timestamptz not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  completed_at timestamptz,
  succeeded boolean,
  dry_run boolean,
  check (expires_at > created_at),
  check ((completed_at is null) = (succeeded is null)),
  check ((completed_at is null) = (dry_run is null)),
  check (completed_at is null or consumed_at is not null)
);
create index cleanup_requests_created_at_idx on cleanup_internal.requests (created_at);
alter table cleanup_internal.requests enable row level security;
revoke all on table cleanup_internal.requests from public, anon, authenticated, service_role;

-- Only the database owner/scheduler can enqueue requests. No service-role JWT
-- or reusable privileged credential is ever sent through pg_net.
create function public.enqueue_cleanup_job(p_function_name text)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_kong_url text;
  v_anon_key text;
  v_payload text;
  v_role text;
  v_token text;
  v_request_id bigint;
  v_now timestamptz := clock_timestamp();
begin
  if p_function_name is null or p_function_name not in (
    'cleanup-orphaned-files', 'cleanup-expired-zips', 'cleanup-invites'
  ) then
    raise exception 'Unsupported cleanup function' using errcode = '22023';
  end if;

  select rtrim(btrim(decrypted_secret), '/') into v_kong_url
  from vault.decrypted_secrets where name = 'kong_url';
  select btrim(decrypted_secret) into v_anon_key
  from vault.decrypted_secrets where name = 'anon_key';

  -- This is the private Docker Compose gateway in both current environments.
  -- Do not send a cleanup token to an arbitrary host configured in Vault.
  if v_kong_url is distinct from 'http://kong:8000' then
    raise exception 'Cleanup kong_url must be http://kong:8000' using errcode = '22023';
  end if;
  if v_anon_key is null or v_anon_key !~ '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' then
    raise exception 'Cleanup anon_key must be a legacy anonymous JWT' using errcode = '22023';
  end if;

  -- Check the role claim before enqueueing. The gateway/edge runtime verifies
  -- the JWT signature; never put a service_role JWT in the HTTP queue.
  v_payload := split_part(v_anon_key, '.', 2);
  begin
    v_role := (convert_from(decode(
      translate(v_payload, '-_', '+/') || repeat('=', (4 - length(v_payload) % 4) % 4),
      'base64'
    ), 'UTF8')::jsonb)->>'role';
  exception when others then
    raise exception 'Cleanup anon_key has an invalid JWT payload' using errcode = '22023';
  end;
  if v_role is distinct from 'anon' then
    raise exception 'Cleanup anon_key must have the anon role' using errcode = '22023';
  end if;

  -- Two random v4 UUIDs give a high-entropy, 64-hex-character nonce.
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  v_request_id := net.http_post(
    url := v_kong_url || '/functions/v1/' || p_function_name,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_anon_key,
      'x-cleanup-token', v_token
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );

  -- pg_net sends only after commit. The audit row and request queue commit
  -- together; an insert failure rolls back the queued request.
  insert into cleanup_internal.requests(function_name, token_hash, http_request_id, created_at, expires_at)
  values (p_function_name, sha256(convert_to(v_token, 'UTF8')), v_request_id,
    v_now, v_now + interval '5 minutes');

  delete from cleanup_internal.requests where created_at < v_now - interval '30 days';
  return v_request_id;
end;
$$;
revoke all on function public.enqueue_cleanup_job(text) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_cleanup_job(text) to postgres;

-- Service-role-only authorization RPC. UPDATE atomically consumes the token;
-- a concurrent/repeated request cannot use the same token a second time.
create function public.consume_cleanup_token(p_function_name text, p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;

  update cleanup_internal.requests
  set consumed_at = clock_timestamp()
  where function_name = p_function_name
    and token_hash = sha256(convert_to(p_token, 'UTF8'))
    and consumed_at is null
    and expires_at > clock_timestamp()
  returning id into v_id;

  return v_id;
end;
$$;
revoke all on function public.consume_cleanup_token(text, text) from public, anon, authenticated, service_role;
grant execute on function public.consume_cleanup_token(text, text) to service_role;

create function public.finish_cleanup_request(p_request_id uuid, p_succeeded boolean, p_dry_run boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_succeeded is null or p_dry_run is null then return false; end if;
  update cleanup_internal.requests
  set completed_at = clock_timestamp(), succeeded = p_succeeded, dry_run = p_dry_run
  where id = p_request_id and consumed_at is not null and completed_at is null;
  return found;
end;
$$;
revoke all on function public.finish_cleanup_request(uuid, boolean, boolean) from public, anon, authenticated, service_role;
grant execute on function public.finish_cleanup_request(uuid, boolean, boolean) to service_role;

-- Preserve the existing job IDs, schedules, owners and databases. Intentionally
-- pause these three jobs in every environment until the new Edge Functions are
-- deployed and checked. Never unschedule/recreate or activate a job implicitly.
do $$
declare
  job record;
  v_count integer := 0;
begin
  for job in
    select jobid, jobname, username from cron.job
    where jobname in ('cleanup-orphaned-files', 'cleanup-expired-zips', 'cleanup-invites')
  loop
    if job.username <> 'postgres' then
      raise exception 'Unexpected cleanup cron owner for %: %', job.jobname, job.username;
    end if;
    perform cron.alter_job(job.jobid,
      command := format('select public.enqueue_cleanup_job(%L);', job.jobname),
      active := false);
    v_count := v_count + 1;
  end loop;
  if v_count <> 3 then
    raise exception 'Expected 3 existing cleanup cron jobs, found %', v_count;
  end if;
end;
$$;

notify pgrst, 'reload schema';
