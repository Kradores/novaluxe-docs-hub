import { test } from "node:test";
import assert from "node:assert/strict";
import { BUCKETS, cleanupBucket } from "../functions/cleanup-orphaned-files/cleanup.ts";

const now = Date.parse("2026-12-20T12:00:00Z");
const options = { now, minAgeMs: 86_400_000, maxDeletions: 500, dryRun: false };
const oldDate = "2026-12-18T12:00:00Z";
const oldFile = (name) => ({ id: name, name, updated_at: oldDate });

const makeClient = ({
  rows = {},
  folders = {},
  pageSize = 2,
  failReferences,
  failListing,
  failRemoval = false,
} = {}) => {
  const removed = [];
  const requests = [];
  const client = {
    from(table) {
      let after;
      const query = {
        select() { return query; },
        not() { return query; },
        order() { return query; },
        limit() { return query; },
        gt(_column, value) { after = value; return query; },
        then(resolve) {
          requests.push({ table, after });
          if (failReferences?.(table, after)) {
            return Promise.resolve({ data: null, error: { message: "Database unavailable" } }).then(resolve);
          }
          const data = (rows[table] ?? [])
            .filter((row) => !after || row.id > after)
            .slice(0, pageSize);
          return Promise.resolve({ data, error: null }).then(resolve);
        },
      };
      return query;
    },
    storage: {
      from(bucket) {
        return {
          async list(prefix, { offset }) {
            if (failListing?.(prefix, offset)) {
              return { data: null, error: { message: "Storage unavailable" } };
            }
            return {
              data: (folders[prefix] ?? []).slice(offset, offset + pageSize),
              error: null,
            };
          },
          async remove(paths) {
            removed.push({ bucket, paths });
            if (failRemoval) return { data: null, error: { message: "Removal failed" } };
            return { data: paths.map((name) => ({ name })), error: null };
          },
        };
      },
    },
  };
  return { client, removed, requests };
};

const machineryRows = [
  { id: "1", file_path: "machinery/machine-a/type-a/first.pdf" },
  { id: "2", file_path: "machinery/machine-a/type-b/second.pdf" },
  { id: "3", file_path: "machinery/machine-a/type-c/third.pdf" },
];
const tree = {
  "": [{ id: null, name: "machinery" }, oldFile("company.pdf"), oldFile("orphan.pdf"),
    { id: "recent", name: "recent.pdf", updated_at: "2026-12-20T10:00:00Z" }],
  machinery: [{ id: null, name: "machine-a" }],
  "machinery/machine-a": [{ id: null, name: "type-a" }, { id: null, name: "type-b" }, { id: null, name: "type-c" }],
  "machinery/machine-a/type-a": [oldFile("first.pdf")],
  "machinery/machine-a/type-b": [oldFile("second.pdf")],
  "machinery/machine-a/type-c": [oldFile("third.pdf"), oldFile("orphan.pdf")],
};

test("finds references and files across pages, preserving valid machinery and existing uploads", async () => {
  const { client, removed, requests } = makeClient({
    folders: tree,
    rows: { machinery_documents: machineryRows, company_documents: [{ id: "1", file_path: "company.pdf" }] },
  });
  assert.deepEqual(await cleanupBucket(client, "documents", options), { scanned: 7, orphaned: 2, deleted: 2 });
  assert.deepEqual(removed, [{ bucket: "documents", paths: ["machinery/machine-a/type-c/orphan.pdf", "orphan.pdf"] }]);
  assert.ok(requests.some((request) => request.table === "machinery_documents" && request.after === "2"));
});

test("never removes files when a machinery reference query fails", async () => {
  const { client, removed } = makeClient({
    folders: tree,
    failReferences: (table) => table === "machinery_documents",
  });
  await assert.rejects(cleanupBucket(client, "documents", options), /machinery_documents/);
  assert.deepEqual(removed, []);
});

test("never removes files when a later page of references fails", async () => {
  const { client, removed } = makeClient({
    folders: tree,
    rows: { machinery_documents: machineryRows },
    failReferences: (table, after) => table === "machinery_documents" && after === "2",
  });
  await assert.rejects(cleanupBucket(client, "documents", options), /machinery_documents/);
  assert.deepEqual(removed, []);
});

test("never removes files when listing a nested folder or later page fails", async () => {
  const { client, removed } = makeClient({
    folders: tree, failListing: (prefix, offset) => prefix === "" && offset === 2,
  });
  await assert.rejects(cleanupBucket(client, "documents", options), /Could not list/);
  assert.deepEqual(removed, []);
});

test("dry run respects the deletion limit and does not remove anything", async () => {
  const { client, removed } = makeClient({ folders: tree });
  const result = await cleanupBucket(client, "documents", { ...options, dryRun: true, maxDeletions: 1 });
  assert.deepEqual(result, { scanned: 7, orphaned: 1, deleted: 0 });
  assert.deepEqual(removed, []);
});

test("reports storage removal failure rather than reporting deletion success", async () => {
  const { client } = makeClient({ folders: tree, failRemoval: true });
  await assert.rejects(cleanupBucket(client, "documents", options), /Could not remove/);
});

test("preserves original reference configuration for the other buckets", () => {
  assert.deepEqual(BUCKETS["collection-uploaded-documents"], [{ table: "collection_uploaded_documents", column: "file_path" }]);
  assert.deepEqual(BUCKETS["worker-photos"], [{ table: "workers", column: "photo_path" }]);
});
