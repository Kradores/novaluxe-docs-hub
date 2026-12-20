import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";

import {
  compareExpirationDates,
  getMachineryFileName,
  isCalendarDate,
  isValidMachineryDocument,
} from "../lib/machinery-documents.ts";
import { getCalendarDocumentStatus } from "../lib/document-status.ts";

// Exercise the actual Server Actions with controlled database/storage responses.
const fixture = { role: "admin", result: {}, info: {}, removal: {}, signed: {}, calls: [], client: null };
globalThis.__machineryM3Test = fixture;

const mocks = {
  "next/cache": `export const revalidatePath = (...args) => globalThis.__machineryM3Test.calls.push(["revalidatePath", ...args]);`,
  "@/integrations/supabase/server": `export const createSupabaseServerClient = async () => globalThis.__machineryM3Test.client;`,
  "@/lib/server/user": `export const getUserRoleName = async () => globalThis.__machineryM3Test.role;`,
};
const aliases = {
  "@/config/site": "../config/site.ts",
  "@/lib/machinery-documents": "../lib/machinery-documents.ts",
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(aliases, specifier)) {
      return { url: new URL(aliases[specifier], import.meta.url).href, shortCircuit: true };
    }
    if (Object.hasOwn(mocks, specifier)) {
      return { url: `data:text/javascript,${encodeURIComponent(mocks[specifier])}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { createMachine, deleteMachine, getMachines } = await import("../app/[locale]/machinery-documents/actions.ts");
const { getMachineById, getMachineWithDocumentsById, insertMachineryDocument, deleteMachineryDocument, getSignedDocumentUrl } =
  await import("../app/[locale]/machinery-documents/[id]/actions.ts");
hooks.deregister();

const machineId = "f5555555-0000-4000-8000-000000000001";
const otherMachineId = "f5555555-0000-4000-8000-000000000002";
const typeId = "f4444444-0000-4000-8000-000000000001";
const documentId = "f6666666-0000-4000-8000-000000000001";
const objectId = "f7777777-0000-4000-8000-000000000001";
const input = {
  machine_id: machineId,
  machinery_document_type_id: typeId,
  file_name: "insurance.pdf",
  file_path: `machinery/${machineId}/${typeId}/${objectId}-insurance.pdf`,
  file_type: "application/pdf",
  file_size: 100,
  expiration_date: "2026-12-20",
};
const stored = {
  machinery_document_type_id: typeId,
  file_name: input.file_name,
  file_path: input.file_path,
};

beforeEach(() => {
  fixture.role = "admin";
  fixture.calls = [];
  fixture.result = { data: null, error: null };
  fixture.info = { data: { size: 100 }, error: null };
  fixture.removal = { data: [], error: null };
  fixture.signed = { data: { signedUrl: "http://kong:8000/storage/v1/object/sign/documents/file?token=mock" }, error: null };
  process.env.SUPABASE_URL = "http://kong:8000";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:8000";
  process.env.MAX_SECONDS_FILE_DOWNLOAD = "60";

  const query = {
    async insert(values) { fixture.calls.push(["insert", values]); return fixture.result; },
    delete() { fixture.calls.push(["delete"]); return query; },
    eq(column, value) { fixture.calls.push(["eq", column, value]); return query; },
    select(columns) { fixture.calls.push(["select", columns]); return query; },
    order(column) { fixture.calls.push(["order", column]); return query; },
    async maybeSingle() { return fixture.result; },
    then(resolve) { return Promise.resolve(fixture.result).then(resolve); },
  };
  fixture.client = {
    from(table) { fixture.calls.push(["from", table]); return query; },
    storage: {
      from(bucket) {
        fixture.calls.push(["bucket", bucket]);
        return {
          async info(path) { fixture.calls.push(["info", path]); return fixture.info; },
          async remove(paths) { fixture.calls.push(["remove", paths]); return fixture.removal; },
          async createSignedUrl(path, ttl, options) { fixture.calls.push(["sign", path, ttl, options]); return fixture.signed; },
        };
      },
    },
  };
});

test("machine creation trims names and invalidates the catalog", async () => {
  assert.deepEqual(await createMachine(" JCB 3CX "), { success: true });
  assert.deepEqual(fixture.calls, [
    ["from", "machines"], ["insert", { name: "JCB 3CX" }],
    ["revalidatePath", "/[locale]/machinery-documents", "page"],
  ]);
});

test("invalid machine names and regular or roleless users cannot mutate", async () => {
  assert.deepEqual(await createMachine(" "), { success: false, error: "errorInvalidName" });
  for (const role of ["user", undefined]) {
    fixture.role = role;
    assert.deepEqual(await createMachine("JCB"), { success: false, error: "errorForbidden" });
    assert.deepEqual(await deleteMachine(machineId), { success: false, error: "errorForbidden" });
    assert.deepEqual(await insertMachineryDocument(input), { success: false, error: "errorForbidden" });
    assert.deepEqual(await deleteMachineryDocument(machineId, documentId), { success: false, error: "errorForbidden" });
  }
  assert.deepEqual(fixture.calls, []);
});

test("machine list uses the embedded document count and stable ordering", async () => {
  fixture.result.data = [{ id: machineId, name: "JCB 3CX", created_at: "2026-12-20", machinery_documents: [{ count: 4 }] }];
  assert.deepEqual(await getMachines(), [{ id: machineId, name: "JCB 3CX", created_at: "2026-12-20", document_count: 4 }]);
  assert.deepEqual(fixture.calls, [
    ["from", "machines"], ["select", "id, name, created_at, machinery_documents(count)"],
    ["order", "name"], ["order", "id"],
  ]);
});

test("referenced machine cannot be deleted; no storage call is made", async () => {
  fixture.result.error = { code: "23503" };
  assert.deepEqual(await deleteMachine(machineId), { success: false, error: "errorInUse" });
  assert.equal(fixture.calls.some(([method]) => method === "bucket"), false);
  assert.equal(fixture.calls.some(([method]) => method === "revalidatePath"), false);
});

test("machine delete acknowledges only a returned row, and storage cleanup is deferred", async () => {
  assert.deepEqual(await deleteMachine(machineId), { success: false, error: "errorNotFound" });
  fixture.result.data = { id: machineId };
  assert.deepEqual(await deleteMachine(machineId), { success: true });
  assert.equal(fixture.calls.some(([method]) => method === "bucket"), false);
  assert.ok(fixture.calls.some(([method, path]) => method === "revalidatePath" && path.endsWith("/[id]")));
});

test("machine queries return not found for invalid IDs without querying the database", async () => {
  assert.equal(await getMachineById("bad"), null);
  assert.equal(await getMachineWithDocumentsById("bad"), null);
  assert.deepEqual(fixture.calls, []);
  fixture.result.data = { id: machineId, name: "JCB", created_at: "2026-12-20", machinery_documents: [] };
  assert.equal((await getMachineWithDocumentsById(machineId)).id, machineId);
  assert.ok(fixture.calls.some(([method, column, value]) => method === "eq" && column === "id" && value === machineId));
});

test("upload rejects invalid calendar dates, paths, sizes and wrong machine ownership before storage or database access", async () => {
  for (const invalid of [
    { ...input, file_path: "company-documents/insurance.pdf" },
    { ...input, machine_id: otherMachineId },
    { ...input, file_path: `${input.file_path}/extra` },
    { ...input, file_name: "../insurance.pdf" },
    { ...input, expiration_date: "2026-02-30" },
    { ...input, expiration_date: "2026-12-20T00:00:00Z" },
    { ...input, file_size: 0 },
    { ...input, file_size: 1.2 },
  ]) {
    assert.equal(isValidMachineryDocument(invalid), false);
    assert.deepEqual(await insertMachineryDocument(invalid), { success: false, error: "errorInvalidInput" });
  }
  assert.deepEqual(fixture.calls, []);
});

test("verifies storage object and size before inserting metadata; whitelists fields", async () => {
  fixture.info.data.size = 99;
  assert.deepEqual(await insertMachineryDocument(input), { success: false, error: "errorStorage" });
  assert.ok(!fixture.calls.some(([method]) => method === "insert"));

  fixture.info.data.size = 100;
  fixture.calls = [];
  assert.deepEqual(await insertMachineryDocument({ ...input, id: documentId, extra: true }), { success: true });
  assert.deepEqual(fixture.calls.slice(0, 4), [
    ["bucket", "documents"], ["info", input.file_path],
    ["from", "machinery_documents"], ["insert", input],
  ]);
});

test("duplicate, foreign key and permission errors from the document insert are translatable", async () => {
  for (const [code, expected] of [["23505", "errorDuplicate"], ["23503", "errorUnavailable"], ["42501", "errorForbidden"]]) {
    fixture.result.error = { code };
    assert.deepEqual(await insertMachineryDocument(input), { success: false, error: expected });
  }
  assert.ok(!fixture.calls.some(([method]) => method === "remove" || method === "revalidatePath"));
});

test("document delete uses both identity filters and does not touch storage for zero rows", async () => {
  assert.deepEqual(await deleteMachineryDocument(machineId, documentId), { success: false, error: "errorNotFound" });
  assert.deepEqual(fixture.calls, [
    ["from", "machinery_documents"], ["delete"], ["eq", "machine_id", machineId],
    ["eq", "id", documentId], ["select", "machinery_document_type_id, file_path, file_name"],
  ]);
});

test("document delete removes only the path returned by successful metadata deletion", async () => {
  fixture.result.data = stored;
  assert.deepEqual(await deleteMachineryDocument(machineId, documentId), { success: true, cleanupPending: false });
  assert.deepEqual(fixture.calls.slice(5, 7), [["bucket", "documents"], ["remove", [input.file_path]]]);
  assert.ok(fixture.calls.some(([method]) => method === "revalidatePath"));
});

test("failed physical removal or invalid stored path is deferred to orphan cleanup", async () => {
  fixture.result.data = stored;
  fixture.removal.error = { message: "Storage unavailable" };
  assert.deepEqual(await deleteMachineryDocument(machineId, documentId), { success: true, cleanupPending: true });
  fixture.calls = [];
  fixture.result.data = { ...stored, file_path: "worker/document.pdf" };
  assert.deepEqual(await deleteMachineryDocument(machineId, documentId), { success: true, cleanupPending: true });
  assert.ok(!fixture.calls.some(([method]) => method === "remove"));
});

test("regular user can download a document by scoped identity and receives a public signed attachment URL", async () => {
  fixture.role = "user";
  fixture.result.data = stored;
  const result = await getSignedDocumentUrl(machineId, documentId);
  assert.deepEqual(result, { success: true, url: "http://localhost:8000/storage/v1/object/sign/documents/file?token=mock" });
  assert.ok(fixture.calls.some(([method, column, value]) => method === "eq" && column === "machine_id" && value === machineId));
  assert.ok(fixture.calls.some(([method, path, ttl, options]) => method === "sign" && path === input.file_path && ttl === 60 && options.download === input.file_name));
});

test("roleless users and out-of-scope or missing downloads are rejected before signing", async () => {
  fixture.role = undefined;
  assert.deepEqual(await getSignedDocumentUrl(machineId, documentId), { success: false, error: "errorForbidden" });
  assert.deepEqual(fixture.calls, []);
  fixture.role = "user";
  assert.deepEqual(await getSignedDocumentUrl(machineId, documentId), { success: false, error: "errorNotFound" });
  fixture.result.data = { ...stored, file_path: input.file_path.replace(machineId, otherMachineId) };
  assert.deepEqual(await getSignedDocumentUrl(machineId, documentId), { success: false, error: "error" });
  assert.ok(!fixture.calls.some(([method]) => method === "sign"));
});

test("calendar validity is inclusive, optional, and expiration sorting compares expiration not creation", () => {
  assert.equal(isCalendarDate("2024-02-29"), true);
  assert.equal(isCalendarDate("2026-02-29"), false);
  assert.equal(getCalendarDocumentStatus("2026-12-20", "2026-12-20"), "active");
  assert.equal(getCalendarDocumentStatus("2026-12-19", "2026-12-20"), "expired");
  assert.equal(getCalendarDocumentStatus(null, "2026-12-20"), "noExpiration");
  assert.equal(compareExpirationDates(null, "2026-12-20"), -1);
  assert.equal(compareExpirationDates("2026-12-20", "2026-12-19"), 1);
  assert.equal(compareExpirationDates(null, null), 0);
});

test("long sanitized filenames preserve the extension and use a safe fallback", () => {
  assert.equal(getMachineryFileName(".pdf"), "document.pdf");
  assert.equal(getMachineryFileName("..."), "document");
  const long = getMachineryFileName(`${"a".repeat(250)}.pdf`);
  assert.equal(long.length, 200);
  assert.ok(long.endsWith(".pdf"));
});

test("English and Spanish contain matching M3 namespaces and substitutions", async () => {
  const [en, es] = await Promise.all(["en", "es"].map(async (locale) => JSON.parse(await readFile(new URL(`../messages/${locale}.json`, import.meta.url), "utf8"))));
  const flatten = (object, prefix = "") => Object.entries(object).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [[path, (value.match(/\{\w+(?=[},])/g) ?? []).sort()]] : flatten(value, path);
  });
  for (const namespace of ["machines", "machineryDocuments"]) {
    assert.deepEqual(flatten(en[namespace]), flatten(es[namespace]));
  }
  for (const messages of [en, es]) {
    assert.ok(messages.nav.machineryDocuments);
    for (const key of ["active", "expired", "noExpiration"]) assert.ok(messages.common[key]);
  }
});
