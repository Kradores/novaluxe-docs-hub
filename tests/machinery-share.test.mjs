import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";

const fixture = { calls: [], lookup: {}, manifest: {}, signed: {}, client: null };
globalThis.__machineryM5Test = fixture;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/integrations/supabase/admin") {
      return {
        url: 'data:text/javascript,export const createSupabaseAdminClient = () => globalThis.__machineryM5Test.client;',
        shortCircuit: true,
      };
    }
    if (specifier.startsWith("@/")) {
      return { url: new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, shortCircuit: true };
    }
    if (specifier === "../site") {
      return { url: new URL("../config/site.ts", import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { getCollectionPreview, getZipStatus, getZipDownloadUrl } = await import("../app/(public)/[locale]/share/[token]/actions.ts");
const { buildSharePreview, shouldShowBottomDownload } = await import("../lib/share-collection.ts");
const { isSharePath } = await import("../config/auth/routes.ts");
hooks.deregister();

const id = (n) => `f5555555-0000-4000-8000-${String(n).padStart(12, "0")}`;
const collectionId = id(1), token = id(2);
const zipPath = `collections/${collectionId}.zip`;
const row = (overrides = {}) => ({
  category: "machinery", id: id(3), entity_id: id(4), entity_name: "Same machine",
  document_type_id: id(5), document_type_name: "Insurance",
  file_name: "insurance.pdf", file_path: "machinery/secret.pdf", file_size: 100,
  ...overrides,
});

beforeEach(() => {
  fixture.calls = [];
  fixture.lookup = {
    data: { id: collectionId, name: "M5 collection", expires_at: new Date(Date.now() + 3600000).toISOString(), zip_status: "ready", zip_path: zipPath },
    error: null,
  };
  fixture.manifest = { data: [row()], error: null };
  fixture.signed = { data: { signedUrl: "http://kong:8000/storage/v1/object/sign/documents/file?token=signed" }, error: null };
  process.env.SUPABASE_URL = "http://kong:8000";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:8000";
  const query = {
    select(value) { fixture.calls.push(["select", value]); return query; },
    eq(...args) { fixture.calls.push(["eq", ...args]); return query; },
    async maybeSingle() { return fixture.lookup; },
  };
  fixture.client = {
    from(table) { fixture.calls.push(["from", table]); return query; },
    async rpc(name, args) {
      fixture.calls.push(["rpc", name, args]);
      return fixture.manifest;
    },
    storage: {
      from(bucket) {
        fixture.calls.push(["bucket", bucket]);
        return { async createSignedUrl(...args) { fixture.calls.push(["sign", ...args]); return fixture.signed; } };
      },
    },
  };
});

test("initial preview automatically includes ready status and only public metadata", async () => {
  const result = await getCollectionPreview(token);
  assert.equal(result.status, "available");
  assert.equal(result.zipStatus, "ready");
  assert.equal(result.name, "M5 collection");
  assert.deepEqual(result.preview.machineryDocuments, [{
    id: id(4), name: "Same machine", documents: [{ id: id(3), documentType: "Insurance", fileName: "insurance.pdf" }],
  }]);
  assert.deepEqual(fixture.calls.map((call) => call[0]), ["from", "select", "eq", "rpc"]);
  assert.deepEqual(fixture.calls[2], ["eq", "share_token", token]);
  assert.deepEqual(fixture.calls[3], ["rpc", "get_collection_document_manifest", { p_collection_id: collectionId }]);
  assert.equal(JSON.stringify(result).includes("secret.pdf"), false);
  assert.equal(JSON.stringify(result).includes("file_path"), false);
  assert.equal(JSON.stringify(result).includes("zip_path"), false);
  assert.equal(JSON.stringify(result).includes("file_size"), false);
});

test("invalid or expired tokens cannot load a manifest or sign a ZIP", async () => {
  for (const invalid of [null, "", "bad", { token }, "undefined"]) {
    assert.deepEqual(await getCollectionPreview(invalid), { status: "notFound" });
    assert.equal(await getZipStatus(invalid), "notFound");
    assert.deepEqual(await getZipDownloadUrl(invalid), { success: false, status: "notFound" });
  }
  assert.deepEqual(fixture.calls, []);
  fixture.lookup.data.expires_at = new Date(Date.now() - 1).toISOString();
  assert.deepEqual(await getCollectionPreview(token), { status: "expired" });
  assert.equal(await getZipStatus(token), "expired");
  assert.deepEqual(await getZipDownloadUrl(token), { success: false, status: "expired" });
  assert.equal(fixture.calls.some((call) => ["rpc", "sign"].includes(call[0])), false);
});

test("not found and database failure are distinct; no raw errors are exposed", async () => {
  fixture.lookup.data = null;
  assert.deepEqual(await getCollectionPreview(token), { status: "notFound" });
  assert.equal(await getZipStatus(token), "notFound");
  fixture.lookup.error = { message: "private DB details" };
  assert.deepEqual(await getCollectionPreview(token), { status: "error" });
  assert.deepEqual(await getZipDownloadUrl(token), { success: false, status: "error" });
  assert.equal(fixture.calls.some((call) => ["rpc", "sign"].includes(call[0])), false);
});

test("manifest query failure is not a successful empty preview", async () => {
  fixture.manifest = { data: null, error: { message: "private" } };
  assert.deepEqual(await getCollectionPreview(token), { status: "error" });
  fixture.manifest = { data: [], error: null };
  const result = await getCollectionPreview(token);
  assert.equal(result.status, "available");
  assert.deepEqual(result.preview, { companyDocuments: [], workerDocuments: [], machineryDocuments: [], uploadedDocuments: [] });
});

test("status recheck reads current state without loading document paths", async () => {
  for (const status of ["idle", "processing", "failed", "ready"]) {
    fixture.lookup.data.zip_status = status;
    assert.equal(await getZipStatus(token), status);
  }
  assert.equal(fixture.calls.some((call) => call[0] === "rpc"), false);
});

test("a ready download signs exactly the scoped ZIP, as an attachment", async () => {
  const result = await getZipDownloadUrl(token);
  assert.deepEqual(result, { success: true, url: "http://localhost:8000/storage/v1/object/sign/documents/file?token=signed" });
  assert.deepEqual(fixture.calls.slice(-2), [["bucket", "documents"], ["sign", zipPath, 600, { download: true }]]);
});

test("download TTL is capped at remaining collection validity", async () => {
  fixture.lookup.data.expires_at = new Date(Date.now() + 60_000).toISOString();
  assert.equal((await getZipDownloadUrl(token)).success, true);
  const sign = fixture.calls.find((call) => call[0] === "sign");
  assert.ok(sign[2] > 0 && sign[2] <= 60);
});

test("non-ready or unrelated paths are never signed", async () => {
  for (const status of ["idle", "processing", "failed"]) {
    fixture.lookup.data.zip_status = status;
    assert.deepEqual(await getZipDownloadUrl(token), { success: false, status });
  }
  fixture.lookup.data.zip_status = "ready";
  for (const path of [null, "machinery/private.pdf", `collections/${id(99)}.zip`]) {
    fixture.lookup.data.zip_path = path;
    assert.equal(await getZipStatus(token), "failed");
    assert.deepEqual(await getZipDownloadUrl(token), { success: false, status: "failed" });
  }
  assert.equal(fixture.calls.some((call) => call[0] === "sign"), false);
});

test("signing errors are translated into an unavailable result", async () => {
  fixture.signed = { data: null, error: { message: "private" } };
  assert.deepEqual(await getZipDownloadUrl(token), { success: false, status: "error" });
});

test("preview preserves duplicate company types and separates same-name worker and machine IDs", () => {
  const preview = buildSharePreview([
    row({ category: "company", id: id(10) }),
    row({ category: "company", id: id(11) }),
    row({ category: "worker", id: id(12), entity_id: id(20), entity_name: "__proto__" }),
    row({ category: "worker", id: id(13), entity_id: id(21), entity_name: "__proto__" }),
    row({ id: id(14), entity_id: id(22) }),
    row({ id: id(15), entity_id: id(23) }),
    row({ id: id(16), entity_id: id(22) }),
    row({ category: "attachment", id: id(17), file_name: "attached.pdf" }),
  ]);
  assert.equal(preview.companyDocuments.length, 2);
  assert.equal(preview.workerDocuments.length, 2);
  assert.equal(preview.machineryDocuments.length, 2);
  assert.equal(preview.machineryDocuments[0].documents.length, 2);
  assert.deepEqual(preview.uploadedDocuments, [{ id: id(17), file_name: "attached.pdf" }]);
});

test("public route matching allows token links but not arbitrary nested routes", () => {
  assert.equal(isSharePath(`/share/${token}`), true);
  assert.equal(isSharePath(`/share/${token}/`), true);
  for (const path of ["/share", "/share/", "/share-other/abc", "/construction-site/abc", "/share/abc/def"]) {
    assert.equal(isSharePath(path), false);
  }
});

test("bottom download uses only overflowing content, not the button itself", () => {
  assert.equal(shouldShowBottomDownload(500, 800), false);
  assert.equal(shouldShowBottomDownload(800, 800), false);
  assert.equal(shouldShowBottomDownload(802, 800), true);
  assert.equal(shouldShowBottomDownload(802, 900), false);
});

test("both locales include all matching share labels and status messages", async () => {
  const load = async (lang) => JSON.parse(await readFile(new URL(`../messages/${lang}.json`, import.meta.url), "utf8")).share;
  const flatten = (obj, prefix = "") => Object.entries(obj).flatMap(([key, value]) =>
    typeof value === "object" ? flatten(value, `${prefix}${key}.`) : [[`${prefix}${key}`, [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()]],
  ).sort(([a], [b]) => a.localeCompare(b));
  assert.deepEqual(flatten(await load("en")), flatten(await load("es")));
});
