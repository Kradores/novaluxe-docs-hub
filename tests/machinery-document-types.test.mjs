import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";

// Exercise the actual Server Actions without booting Next.js or contacting
// Supabase. Database-level enforcement is covered by the M1 acceptance tests.
const fixture = {
  role: "admin",
  result: {},
  calls: [],
  client: null,
};
globalThis.__machineryTypeTest = fixture;

const mocks = {
  "next/cache": `export const revalidatePath = (...args) => globalThis.__machineryTypeTest.calls.push(["revalidatePath", ...args]);`,
  "@/integrations/supabase/server": `export const createSupabaseServerClient = async () => globalThis.__machineryTypeTest.client;`,
  "@/lib/server/user": `export const getUserRoleName = async () => globalThis.__machineryTypeTest.role;`,
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/config/site") {
      return { url: new URL("../config/site.ts", import.meta.url).href, shortCircuit: true };
    }
    if (Object.hasOwn(mocks, specifier)) {
      return { url: `data:text/javascript,${encodeURIComponent(mocks[specifier])}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { createDocumentType, deleteDocumentType, getDocumentTypes } = await import(
  "../app/[locale]/machinery-document-types/actions.ts"
);
hooks.deregister();

const record = { id: "f4444444-0000-4000-8000-000000000001", name: "Insurance", created_at: "2026-12-20T12:00:00Z" };

beforeEach(() => {
  fixture.role = "admin";
  fixture.result = { data: null, error: null };
  fixture.calls = [];
  const query = {
    async insert(values) {
      fixture.calls.push(["insert", values]);
      return fixture.result;
    },
    delete() {
      fixture.calls.push(["delete"]);
      return query;
    },
    eq(column, value) {
      fixture.calls.push(["eq", column, value]);
      return query;
    },
    select(columns) {
      fixture.calls.push(["select", columns]);
      return query;
    },
    async maybeSingle() {
      return fixture.result;
    },
    async order(column, options) {
      fixture.calls.push(["order", column, options]);
      return fixture.result;
    },
  };
  fixture.client = {
    from(table) {
      fixture.calls.push(["from", table]);
      return query;
    },
  };
});

test("admin creates a trimmed name and revalidates the localized page", async () => {
  assert.deepEqual(await createDocumentType("  Insurance  "), { success: true });
  assert.deepEqual(fixture.calls, [
    ["from", "machinery_document_types"],
    ["insert", { name: "Insurance" }],
    ["revalidatePath", "/[locale]/machinery-document-types", "page"],
  ]);
});

test("blank and non-string names are rejected before a database mutation", async () => {
  for (const value of ["", "   ", null]) {
    assert.deepEqual(await createDocumentType(value), { success: false, error: "errorInvalidName" });
  }
  assert.deepEqual(fixture.calls, []);
});

test("duplicate creation is returned as a translatable error", async () => {
  fixture.result.error = { code: "23505" };
  assert.deepEqual(await createDocumentType("INSURANCE"), { success: false, error: "errorDuplicate" });
  assert.ok(!fixture.calls.some(([method]) => method === "revalidatePath"));
});

test("regular users and roleless callers cannot create or delete types", async () => {
  for (const role of ["user", undefined]) {
    fixture.role = role;
    assert.deepEqual(await createDocumentType("Insurance"), { success: false, error: "errorForbidden" });
    assert.deepEqual(await deleteDocumentType(record.id), { success: false, error: "errorForbidden" });
  }
  assert.deepEqual(fixture.calls, []);
});

test("database rejection is respected even when metadata says admin", async () => {
  fixture.result.error = { code: "42501" };
  assert.deepEqual(await createDocumentType("Insurance"), { success: false, error: "errorForbidden" });
  assert.deepEqual(await deleteDocumentType(record.id), { success: false, error: "errorForbidden" });
  assert.ok(!fixture.calls.some(([method]) => method === "revalidatePath"));
});

test("super admin can delete an existing unreferenced type", async () => {
  fixture.role = "super_admin";
  fixture.result.data = { id: record.id };
  assert.deepEqual(await deleteDocumentType(record.id), { success: true });
  assert.deepEqual(fixture.calls, [
    ["from", "machinery_document_types"],
    ["delete"],
    ["eq", "id", record.id],
    ["select", "id"],
    ["revalidatePath", "/[locale]/machinery-document-types", "page"],
  ]);
});

test("database foreign key restrictions produce the in-use error", async () => {
  fixture.result.error = { code: "23503" };
  assert.deepEqual(await deleteDocumentType(record.id), { success: false, error: "errorInUse" });
  assert.ok(!fixture.calls.some(([method]) => method === "revalidatePath"));
});

test("deleting no rows does not report success", async () => {
  assert.deepEqual(await deleteDocumentType(record.id), { success: false, error: "errorNotFound" });
  assert.ok(!fixture.calls.some(([method]) => method === "revalidatePath"));
});

test("reading types selects only the catalog fields; query failure is not treated as an empty result", async () => {
  fixture.result.data = [record];
  assert.deepEqual(await getDocumentTypes(), [record]);
  assert.deepEqual(fixture.calls, [
    ["from", "machinery_document_types"],
    ["select", "id, name, created_at"],
    ["order", "created_at", { ascending: false }],
  ]);
  fixture.result = { data: null, error: { message: "Unavailable" } };
  await assert.rejects(getDocumentTypes(), /Could not load machinery document types/);
});

test("English and Spanish include the same machinery translation keys and interpolation arguments", async () => {
  const readMessages = async (locale) =>
    JSON.parse(await readFile(new URL(`../messages/${locale}.json`, import.meta.url), "utf8"));

  const flatten = (object, prefix = "") =>
    Object.entries(object).flatMap(([key, value]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      return typeof value === "string" ? [[path, value]] : flatten(value, path);
    });

  const [en, es] = await Promise.all([readMessages("en"), readMessages("es")]);
  const args = (value) => (value.match(/\{\w+\}/g) ?? []).sort();
  const keysAndArgs = (messages) =>
    flatten(messages.machineryDocumentTypes).map(([key, value]) => [key, args(value)]);
  assert.deepEqual(keysAndArgs(en), keysAndArgs(es));

  for (const messages of [en, es]) {
    assert.ok(messages.nav.machineryDocumentTypes);
    assert.ok(messages.documentTypes.machinery.title);
    assert.ok(messages.documentTypes.machinery.description);
    assert.ok(messages.documentTypes.machinery.submit);
    for (const key of ["errorDuplicate", "errorInvalidName", "errorForbidden", "error"]) {
      assert.ok(messages.machineryDocumentTypes.create[key]);
    }
    for (const key of ["errorInUse", "errorNotFound", "errorForbidden", "error"]) {
      assert.ok(messages.machineryDocumentTypes.delete[key]);
    }
  }
});
