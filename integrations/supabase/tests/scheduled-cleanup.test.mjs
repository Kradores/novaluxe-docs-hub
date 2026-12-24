import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runAuthorizedCleanup } from "../functions/_shared/cleanup-auth.ts";
import { cleanupExpiredZips } from "../functions/cleanup-expired-zips/cleanup.ts";
import { cleanupExpiredInvites } from "../functions/cleanup-invites/cleanup.ts";

const TOKEN = "a".repeat(64);
const ID = "f4444444-0000-4000-8000-000000000001";
const ZIP_PATH = `collections/${ID}.zip`;
const CUTOFF = "2026-12-24T00:00:00.000Z";
const request = (token = TOKEN, method = "POST") => new Request("http://edge/cleanup", {
  method, headers: token == null ? {} : { "x-cleanup-token": token },
});
const authorization = ({ consume = { data: ID, error: null }, finish = { data: true, error: null } } = {}) => {
  const calls = [];
  const client = { async rpc(name, params) {
    calls.push([name, params]);
    const result = name === "consume_cleanup_token" ? consume : finish;
    if (result instanceof Error) throw result;
    return result;
  } };
  return { client, calls };
};
const mustNotExecute = async () => { assert.fail("cleanup was invoked without authorization"); };

test("missing, malformed and wrong-method requests are rejected before any RPC", async () => {
  const { client, calls } = authorization();
  for (const [req, status] of [[request(null), 401], [request("bad"), 401], [request(TOKEN, "GET"), 405]]) {
    assert.equal((await runAuthorizedCleanup(req, client, "cleanup-invites", true, mustNotExecute)).status, status);
  }
  assert.deepEqual(calls, []);
});

test("expired, wrong endpoint or already consumed token denied by database cannot execute", async () => {
  const { client, calls } = authorization({ consume: { data: null, error: null } });
  const response = await runAuthorizedCleanup(request(), client, "cleanup-expired-zips", false, mustNotExecute);
  assert.equal(response.status, 401);
  assert.deepEqual(calls, [["consume_cleanup_token", { p_function_name: "cleanup-expired-zips", p_token: TOKEN }]]);
});

test("authorization service failures or invalid responses fail closed", async () => {
  for (const consume of [{ data: null, error: { message: "unavailable" } }, { data: true, error: null }, new Error("network")]) {
    const { client, calls } = authorization({ consume });
    assert.equal((await runAuthorizedCleanup(request(), client, "cleanup-invites", true, mustNotExecute)).status, 503);
    assert.equal(calls.length, 1);
  }
});

test("authorized execution returns response and records dry-run success", async () => {
  const { client, calls } = authorization();
  const response = await runAuthorizedCleanup(request(), client, "cleanup-orphaned-files", true,
    async () => Response.json({ status: "ok" }));
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [
    ["consume_cleanup_token", { p_function_name: "cleanup-orphaned-files", p_token: TOKEN }],
    ["finish_cleanup_request", { p_request_id: ID, p_succeeded: true, p_dry_run: true }],
  ]);
});

test("failed cleanup or thrown exception records failure and does not claim success", async () => {
  for (const execute of [async () => new Response("failed", { status: 500 }), async () => { throw new Error("unavailable"); }]) {
    const { client, calls } = authorization();
    assert.equal((await runAuthorizedCleanup(request(), client, "cleanup-invites", false, execute)).status, 500);
    assert.deepEqual(calls.at(-1), ["finish_cleanup_request", { p_request_id: ID, p_succeeded: false, p_dry_run: false }]);
  }
});

test("audit failure is reported and work is not automatically retried", async () => {
  for (const finish of [{ data: false, error: null }, { data: null, error: { message: "db error" } }, new Error("network")]) {
    const { client } = authorization({ finish });
    let executions = 0;
    const result = await runAuthorizedCleanup(request(), client, "cleanup-invites", false, async () => {
      executions++;
      return Response.json({ status: "ok" });
    });
    assert.equal(result.status, 500);
    assert.equal(executions, 1);
  }
});

const zipClient = ({ rows = [{ id: ID, zip_path: ZIP_PATH }], readError = null,
  updateData = { id: ID }, updateError = null, removalError = null } = {}) => {
  const calls = [];
  const client = {
    from(table) {
      calls.push(["from", table]);
      let update = false;
      const query = {
        select(...args) { calls.push(["select", ...args]); return query; },
        eq(...args) { calls.push(["eq", ...args]); return query; },
        lt(...args) { calls.push(["lt", ...args]); return query; },
        not(...args) { calls.push(["not", ...args]); return query; },
        order(...args) { calls.push(["order", ...args]); return query; },
        limit(...args) { calls.push(["limit", ...args]); return query; },
        update(...args) { update = true; calls.push(["update", ...args]); return query; },
        async maybeSingle() { assert.equal(update, true); return { data: updateData, error: updateError }; },
        then(resolve) { return Promise.resolve({ data: rows, error: readError }).then(resolve); },
      };
      return query;
    },
    storage: { from(bucket) { return { async remove(paths) {
      calls.push(["remove", bucket, paths]);
      return { data: removalError ? null : paths.map(name => ({ name })), error: removalError };
    } }; } },
  };
  return { client, calls };
};

test("ZIP dry run counts expired scoped paths and never mutates metadata or storage", async () => {
  const { client, calls } = zipClient();
  const result = await cleanupExpiredZips(client, true, CUTOFF);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { status: "ok", dryRun: true, scanned: 1, eligible: 1, deleted: 0, reset: 0, skipped: 0, failed: 0, maxBatchSize: 500 });
  assert.ok(calls.some(c => c[0] === "lt" && c[1] === "expires_at" && c[2] === CUTOFF));
  assert.ok(!calls.some(c => c[0] === "update" || c[0] === "remove"));
});

test("ZIP live mode resets only unchanged expired ready collection before storage removal", async () => {
  const { client, calls } = zipClient();
  const result = await cleanupExpiredZips(client, false, CUTOFF);
  const json = await result.json();
  assert.equal(result.status, 200);
  assert.equal(json.deleted, 1);
  assert.equal(json.reset, 1);
  assert.deepEqual(calls.slice(calls.findIndex(c => c[0] === "update"), -1), [
    ["update", { zip_status: "idle", zip_path: null, zip_generated_at: null, zip_size: null }],
    ["eq", "id", ID], ["eq", "zip_status", "ready"], ["eq", "zip_path", ZIP_PATH],
    ["lt", "expires_at", CUTOFF], ["select", "id"],
  ]);
  assert.deepEqual(calls.at(-1), ["remove", "documents", [ZIP_PATH]]);
});

test("unexpected ZIP path is rejected without any deletion", async () => {
  const { client, calls } = zipClient({ rows: [{ id: ID, zip_path: "machinery/another.pdf" }] });
  const result = await cleanupExpiredZips(client, false, CUTOFF);
  assert.equal(result.status, 500);
  assert.equal((await result.json()).failed, 1);
  assert.ok(!calls.some(c => c[0] === "update" || c[0] === "remove"));
});

test("ZIP read failure, metadata update failure and stale row never delete storage", async () => {
  for (const [options, status] of [[{ readError: { message: "unavailable" } }, 500],
    [{ updateError: { message: "unavailable" } }, 500], [{ updateData: null }, 200]]) {
    const { client, calls } = zipClient(options);
    assert.equal((await cleanupExpiredZips(client, false, CUTOFF)).status, status);
    assert.ok(!calls.some(c => c[0] === "remove"));
  }
});

test("ZIP storage failure reports failure and leaves file for orphan cleanup", async () => {
  const { client } = zipClient({ removalError: { message: "unavailable" } });
  const result = await cleanupExpiredZips(client, false, CUTOFF);
  const json = await result.json();
  assert.equal(result.status, 500);
  assert.equal(json.reset, 1);
  assert.equal(json.deleted, 0);
  assert.equal(json.failed, 1);
});

const inviteClient = ({ count = 2, error = null } = {}) => {
  const calls = [];
  const query = {
    select(...args) { calls.push(["select", ...args]); return query; },
    delete(...args) { calls.push(["delete", ...args]); return query; },
    is(...args) { calls.push(["is", ...args]); return query; },
    lt(...args) { calls.push(["lt", ...args]); return query; },
    then(resolve) { return Promise.resolve({ count, error }).then(resolve); },
  };
  return { client: { from(table) { calls.push(["from", table]); return query; } }, calls };
};

test("invitation dry run is count-only and live deletion uses identical expiry and acceptance filters", async () => {
  for (const dryRun of [true, false]) {
    const { client, calls } = inviteClient();
    const response = await cleanupExpiredInvites(client, dryRun, CUTOFF);
    assert.deepEqual(await response.json(), { status: "ok", dryRun, eligible: 2, deleted: dryRun ? 0 : 2 });
    assert.deepEqual(calls, [["from", "user_invitations"], dryRun
      ? ["select", "id", { count: "exact", head: true }] : ["delete", { count: "exact" }],
      ["is", "accepted_at", null], ["lt", "expires_at", CUTOFF]]);
  }
});

test("invitation failure or missing count is not reported as successful cleanup", async () => {
  for (const input of [{ count: null }, { error: { message: "failed" } }]) {
    const { client } = inviteClient(input);
    assert.equal((await cleanupExpiredInvites(client, true, CUTOFF)).status, 500);
  }
});

const anon = "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.dGVzdA";
const service = "fake-service-key";
const bootstrap = fileURLToPath(new URL("../../../add-supabase-db-vault.ts", import.meta.url));
const mockModule = `export const createClient = (url, key) => ({ async rpc(name, args) {
  if (url !== 'http://kong:8000' || key !== 'fake-service-key' || name !== 'manage_vault_secret') throw new Error('Unexpected client');
  if (args.secret_name === 'kong_url' && args.secret_value !== url) throw new Error('Wrong URL');
  if (args.secret_name === 'anon_key' && args.secret_value !== process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) throw new Error('Wrong anon key');
  console.log('RPC:', args.secret_name);
  if (process.env.TEST_RPC_FAIL === args.secret_name) return { error: { message: 'secret error details' }, data: null };
  return { data: 'created', error: null };
}});`;
const hook = `import { registerHooks } from 'node:module'; registerHooks({resolve(s,c,n) {
  if(s==='@supabase/supabase-js') return {url:'data:text/javascript,'+encodeURIComponent(${JSON.stringify(mockModule)}),shortCircuit:true}; return n(s,c);
}});`;
const runBootstrap = (overrides = {}) => spawnSync(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(hook)}`, bootstrap], {
  encoding: "utf8", env: { ...process.env, SUPABASE_URL: "http://kong:8000/", SUPABASE_SERVICE_ROLE_KEY: service,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anon, TEST_RPC_FAIL: "", ...overrides },
});

test("Vault bootstrap sends the correct anon JWT, performs sequential writes and never logs keys", () => {
  const run = runBootstrap();
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /RPC: kong_url[\s\S]*RPC: anon_key/);
  assert.ok(!run.stdout.includes(anon) && !run.stderr.includes(service));
});

test("Vault bootstrap rejects missing, malformed, service-role and external URL configurations before mutations", () => {
  for (const overrides of [
    { NEXT_PUBLIC_SUPABASE_ANON_KEY: "" }, { NEXT_PUBLIC_SUPABASE_ANON_KEY: "http://kong:8000" },
    { NEXT_PUBLIC_SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.dGVzdA" },
    { SUPABASE_URL: "https://external.invalid" }, { SUPABASE_SERVICE_ROLE_KEY: "" },
  ]) {
    const run = runBootstrap(overrides);
    assert.equal(run.status, 1, run.stderr);
    assert.doesNotMatch(run.stdout, /RPC:/);
  }
});

test("Vault bootstrap exits nonzero and stops after failed first RPC without leaking database error details", () => {
  const run = runBootstrap({ TEST_RPC_FAIL: "kong_url" });
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stdout, /RPC: kong_url/);
  assert.doesNotMatch(run.stdout, /RPC: anon_key/);
  assert.doesNotMatch(run.stderr, /secret error details/);
});
