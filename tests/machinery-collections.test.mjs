import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";

const fixture = { role: "admin", calls: [], result: {}, client: null };
globalThis.__machineryM4Test = fixture;

const mocks = {
  "next/cache": 'export const revalidatePath = () => {};',
  "@/integrations/supabase/server": 'export const createSupabaseServerClient = async () => globalThis.__machineryM4Test.client;',
  "@/integrations/supabase/client": 'export const createSupabaseBrowserClient = () => globalThis.__machineryM4Test.client;',
  "@/lib/server/user": 'export const getUserRoleName = async () => globalThis.__machineryM4Test.role;',
  "@/lib/server/utils": 'export const deleteFolder = async () => {};',
  // Minimal controlled hook harness: run effect cleanup and state updates
  // deterministically, without requiring Next.js or a React DOM renderer.
  react: 'export const useState = (...args) => globalThis.__machineryM4React.useState(...args); export const useEffect = (...args) => globalThis.__machineryM4React.useEffect(...args);',
};

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(mocks, specifier)) {
      return { url: `data:text/javascript,${encodeURIComponent(mocks[specifier])}`, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      return { url: new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, shortCircuit: true };
    }
    if (specifier === "./use-fetch-collection-entities") {
      return { url: new URL("../hooks/use-fetch-collection-entities.ts", import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { createCollection, triggerGenerateCollectionZip } = await import("../app/[locale]/construction-site/[id]/actions.ts");
const { getMachineDocumentWarnings, getValidSelectedIds } = await import("../lib/collection-selection.ts");
const { useFetchCollectionEntities } = await import("../hooks/use-fetch-collection-entities.ts");
const { default: useFetchMachines } = await import("../hooks/use-fetch-machines.ts");
const { default: useFetchWorkers } = await import("../hooks/use-fetch-workers.ts");
hooks.deregister();

const id = (n) => `f4444444-0000-4000-8000-${String(n).padStart(12, "0")}`;
const collectionId = id(1);
const machineId = id(2);
const typeId = id(3);
const expiredTypeId = id(4);
const missingTypeId = id(5);
const input = () => ({
  siteId: id(6),
  name: "  Machinery collection  ",
  expiresAt: new Date(Date.now() + 86400000),
  companyDocumentIds: [],
  workerDocumentTypeIds: [],
  workerIds: [],
  machineryDocumentTypeIds: [typeId, expiredTypeId],
  machineIds: [machineId],
  attachmentsCount: 0,
});

beforeEach(() => {
  fixture.role = "admin";
  fixture.calls = [];
  fixture.result = { data: collectionId, error: null };
  fixture.client = {
    async rpc(name, args) {
      fixture.calls.push([name, args]);
      return fixture.result;
    },
  };
});

test("machinery-only collection forwards all selection arrays to the atomic RPC", async () => {
  const selection = input();
  assert.deepEqual(await createCollection(selection), { success: true, collectionId });
  assert.deepEqual(fixture.calls, [["create_document_collection", {
    p_site_id: selection.siteId,
    p_name: "Machinery collection",
    p_expires_at: selection.expiresAt.toISOString(),
    p_company_document_ids: [],
    p_worker_document_type_ids: [],
    p_worker_ids: [],
    p_machinery_document_type_ids: [typeId, expiredTypeId],
    p_machine_ids: [machineId],
    p_attachments_count: 0,
  }]]);
});

test("mixed collection forwards existing company, worker, attachment selections without extra writes", async () => {
  fixture.role = "super_admin";
  const result = await createCollection({
    ...input(),
    companyDocumentIds: [id(7)],
    workerDocumentTypeIds: [id(8)],
    workerIds: [id(9)],
    attachmentsCount: 2,
    unexpected: "not forwarded",
  });
  assert.deepEqual(result, { success: true, collectionId });
  assert.equal(fixture.calls.length, 1);
  const [, args] = fixture.calls[0];
  assert.deepEqual(args.p_company_document_ids, [id(7)]);
  assert.deepEqual(args.p_worker_document_type_ids, [id(8)]);
  assert.deepEqual(args.p_worker_ids, [id(9)]);
  assert.equal(args.p_attachments_count, 2);
  assert.equal(Object.hasOwn(args, "unexpected"), false);
});

test("attachment-only collection forwards the attachment count with empty catalog selections", async () => {
  const result = await createCollection({
    ...input(),
    machineryDocumentTypeIds: [],
    machineIds: [],
    attachmentsCount: 2,
  });
  assert.deepEqual(result, { success: true, collectionId });
  const [, args] = fixture.calls[0];
  assert.deepEqual(args.p_company_document_ids, []);
  assert.deepEqual(args.p_worker_document_type_ids, []);
  assert.deepEqual(args.p_worker_ids, []);
  assert.deepEqual(args.p_machinery_document_type_ids, []);
  assert.deepEqual(args.p_machine_ids, []);
  assert.equal(args.p_attachments_count, 2);
});

test("invalid inputs are rejected without invoking the database", async () => {
  for (const invalid of [
    null, {}, { ...input(), name: "   " }, { ...input(), siteId: "bad" },
    { ...input(), expiresAt: new Date("invalid") }, { ...input(), expiresAt: new Date(0) },
    { ...input(), expiresAt: "tomorrow" }, { ...input(), machineIds: null },
    { ...input(), machineIds: ["invalid"] }, { ...input(), machineryDocumentTypeIds: [null] },
    { ...input(), attachmentsCount: -1 }, { ...input(), attachmentsCount: 0.5 },
    { ...input(), attachmentsCount: 2147483648 },
  ]) {
    assert.deepEqual(await createCollection(invalid), { success: false, error: "errorInvalidInput" });
  }
  assert.deepEqual(fixture.calls, []);
});

test("regular and roleless users are denied; database denial remains authoritative", async () => {
  for (const role of ["user", undefined]) {
    fixture.role = role;
    assert.deepEqual(await createCollection(input()), { success: false, error: "errorForbidden" });
  }
  assert.deepEqual(fixture.calls, []);
  fixture.role = "admin";
  fixture.result = { data: null, error: { code: "42501" } };
  assert.deepEqual(await createCollection(input()), { success: false, error: "errorForbidden" });
});

test("ZIP generation requires a valid collection ID and admin role", async () => {
  for (const role of ["user", undefined]) {
    fixture.role = role;
    await assert.rejects(() => triggerGenerateCollectionZip(collectionId), /Forbidden/);
  }
  fixture.role = "admin";
  await assert.rejects(() => triggerGenerateCollectionZip("invalid"), /Invalid collection/);
  assert.deepEqual(fixture.calls, []);
  fixture.client.from = (table) => ({
    async insert(payload) {
      fixture.calls.push([table, payload]);
      return { error: null };
    },
  });
  await triggerGenerateCollectionZip(collectionId);
  assert.deepEqual(fixture.calls, [["zip_jobs", { collection_id: collectionId, status: "pending", progress: 0 }]]);
});

test("RPC validation errors map to translated keys without exposing arbitrary database text", async () => {
  const errors = {
    COLLECTION_INVALID_INPUT: "errorInvalidInput",
    COLLECTION_INCOMPLETE_WORKERS: "errorIncompleteWorkers",
    COLLECTION_INCOMPLETE_MACHINERY: "errorIncompleteMachinery",
    COLLECTION_EMPTY: "errorEmpty",
    COLLECTION_SELECTION_CHANGED: "errorSelectionChanged",
    COLLECTION_NO_VALID_COMPANY_DOCUMENTS: "errorNoValidCompanyDocuments",
  };
  for (const [message, key] of Object.entries(errors)) {
    fixture.result = { data: null, error: { code: "P0001", message } };
    assert.deepEqual(await createCollection(input()), { success: false, error: key });
  }
  fixture.result = { data: null, error: { code: "P0001", message: "internal details" } };
  assert.deepEqual(await createCollection(input()), { success: false, error: "error" });
  fixture.result = { data: null, error: { code: "XX000", message: "internal details" } };
  assert.deepEqual(await createCollection(input()), { success: false, error: "error" });
  fixture.result = { data: null, error: { code: "23503" } };
  assert.deepEqual(await createCollection(input()), { success: false, error: "errorSelectionChanged" });
});

test("validation identifies the machine or worker with no valid documents", async () => {
  for (const [entity, key] of [
    ["MACHINE", "errorNoValidMachineDocuments"],
    ["WORKER", "errorNoValidWorkerDocuments"],
  ]) {
    fixture.result = { data: null, error: { code: "P0001", message: `COLLECTION_NO_VALID_${entity}_DOCUMENTS`, details: "Entity 1" } };
    assert.deepEqual(await createCollection(input()), { success: false, error: key, name: "Entity 1" });
  }
});

test("a missing or invalid RPC result cannot start attachment uploading", async () => {
  for (const data of [null, "", {}, "invalid"]) {
    fixture.result = { data, error: null };
    assert.deepEqual(await createCollection(input()), { success: false, error: "error" });
  }
});

test("machine warnings count only selected types, include today as valid and distinguish missing from expired", () => {
  const machine = {
    id: machineId, name: "Machine",
    machinery_documents: [
      { machinery_document_type_id: typeId, expiration_date: "2026-12-20" },
      { machinery_document_type_id: expiredTypeId, expiration_date: "2026-12-19" },
      { machinery_document_type_id: id(10), expiration_date: null },
      { machinery_document_type_id: id(11), expiration_date: "2026-12-18" },
    ],
  };
  assert.deepEqual(getMachineDocumentWarnings(machine, [typeId, expiredTypeId, missingTypeId, id(10)], "2026-12-20"), { missing: 1, expired: 1 });
  assert.deepEqual(getMachineDocumentWarnings(machine, [typeId, typeId, id(10)], "2026-12-20"), { missing: 0, expired: 0 });
  assert.deepEqual(getMachineDocumentWarnings(machine, [], "2026-12-20"), { missing: 0, expired: 0 });
});

test("only current eligible selections may be submitted", () => {
  assert.deepEqual(getValidSelectedIds([{ id: machineId }], [machineId, id(15)]), [machineId]);
  assert.deepEqual(getValidSelectedIds([], [machineId]), []);
});

const createHookHarness = () => {
  const states = [];
  let index = 0;
  let dependencyList;
  let cleanup;
  let nextEffect;
  globalThis.__machineryM4React = {
    useState(initial) {
      const slot = index++;
      if (!(slot in states)) states[slot] = initial;
      return [states[slot], (next) => {
        states[slot] = typeof next === "function" ? next(states[slot]) : next;
      }];
    },
    useEffect(effect, deps) {
      if (!dependencyList || deps.some((dep, i) => dep !== dependencyList[i])) {
        dependencyList = deps;
        nextEffect = effect;
      }
    },
  };
  return {
    render(hook) {
      index = 0;
      return hook();
    },
    flushEffect() {
      if (!nextEffect) return;
      cleanup?.();
      cleanup = nextEffect();
      nextEffect = undefined;
    },
    dispose() { cleanup?.(); },
  };
};

const settle = async () => { await new Promise((resolve) => setImmediate(resolve)); };

test("selection changes hide old results immediately, abort superseded requests, and ignore late responses", async () => {
  const harness = createHookHarness();
  const requests = [];
  const fetch = (types, signal) => new Promise((resolve, reject) => requests.push({ types, signal, resolve, reject }));
  const a = [typeId], b = [expiredTypeId], empty = [];
  const render = (types) => harness.render(() => useFetchCollectionEntities(types, fetch));

  assert.equal(render(a).isLoading, true);
  harness.flushEffect();
  requests[0].resolve([{ id: machineId }]);
  await settle();
  assert.deepEqual(render(a).entities, [{ id: machineId }]);

  assert.deepEqual(render(b).entities, []);
  assert.equal(render(b).isLoading, true);
  harness.flushEffect();
  assert.equal(requests[0].signal.aborted, true);
  render(empty);
  harness.flushEffect();
  assert.equal(requests[1].signal.aborted, true);
  requests[1].resolve([{ id: id(15) }]);
  await settle();
  assert.deepEqual(render(empty).entities, []);
  assert.equal(render(empty).isLoading, false);
  assert.equal(requests.length, 2);
  harness.dispose();
});

test("request failure is not an empty successful result; retry reloads and clears the error", async () => {
  const harness = createHookHarness();
  const types = [typeId];
  const requests = [];
  const fetch = () => new Promise((resolve, reject) => requests.push({ resolve, reject }));
  const render = () => harness.render(() => useFetchCollectionEntities(types, fetch));
  render();
  harness.flushEffect();
  requests[0].reject(new Error("network"));
  await settle();
  const failed = render();
  assert.equal(failed.hasError, true);
  assert.equal(failed.isLoading, false);
  failed.retry();
  assert.equal(render().isLoading, true);
  harness.flushEffect();
  requests[1].resolve([{ id: machineId }]);
  await settle();
  assert.equal(render().hasError, false);
  assert.deepEqual(render().entities, [{ id: machineId }]);
  harness.dispose();
});

test("machine and worker fetches query matching document types, not only active documents", async () => {
  for (const [hook, table, field, name, extra] of [
    [useFetchMachines, "machines", "machinery_documents.machinery_document_type_id", "name", []],
    [useFetchWorkers, "workers", "worker_documents.worker_document_type_id", "full_name", [["eq", "status", "active"]]],
  ]) {
    const harness = createHookHarness();
    const types = [typeId];
    const calls = [];
    const query = {
      select(value) { calls.push(["select", value]); return query; },
      in(...args) { calls.push(["in", ...args]); return query; },
      eq(...args) { calls.push(["eq", ...args]); return query; },
      order(...args) { calls.push(["order", ...args]); return query; },
      async abortSignal(signal) { assert.equal(signal.aborted, false); return { data: [], error: null }; },
    };
    fixture.client = { from(value) { calls.push(["from", value]); return query; } };
    harness.render(() => hook(types));
    harness.flushEffect();
    await settle();
    assert.equal(harness.render(() => hook(types)).isLoading, false);
    assert.deepEqual(calls[0], ["from", table]);
    assert.match(calls[1][1], /!inner\(.*expiration_date\)/);
    assert.deepEqual(calls.slice(2), [["in", field, types], ...extra, ["order", name], ["order", "id"]]);
    harness.dispose();
  }
});

test("English and Spanish have matching collection keys and interpolation arguments", async () => {
  const read = async (language) => JSON.parse(await readFile(new URL(`../messages/${language}.json`, import.meta.url), "utf8"));
  const flatten = (value, prefix = "") => Object.entries(value).flatMap(([key, item]) =>
    typeof item === "object" ? flatten(item, `${prefix}${key}.`) : [[`${prefix}${key}`, [...item.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()]],
  ).sort(([a], [b]) => a.localeCompare(b));
  const en = await read("en");
  const es = await read("es");
  assert.deepEqual(flatten(en.constructionSiteDetail), flatten(es.constructionSiteDetail));
  assert.deepEqual(flatten(en.constructionSite), flatten(es.constructionSite));
});
