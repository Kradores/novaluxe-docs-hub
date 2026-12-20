import type { CollectionManifestDocument, ShareCollectionPreview, ShareDocumentGroup } from "@/types/site-collection";

export const buildSharePreview = (documents: CollectionManifestDocument[]): ShareCollectionPreview => {
  const companyDocuments: ShareCollectionPreview["companyDocuments"] = [];
  const uploadedDocuments: ShareCollectionPreview["uploadedDocuments"] = [];
  const workers = new Map<string, ShareDocumentGroup>();
  const machines = new Map<string, ShareDocumentGroup>();

  for (const row of documents) {
    if (row.category === "attachment") {
      uploadedDocuments.push({ id: row.id, file_name: row.file_name });
      continue;
    }

    if (row.document_type_name === null) throw new Error("Missing document type");
    const doc = { id: row.id, documentType: row.document_type_name, fileName: row.file_name };

    if (row.category === "company") {
      companyDocuments.push(doc);
      continue;
    }

    if (row.category !== "worker" && row.category !== "machinery") {
      throw new Error("Unknown collection document category");
    }
    if (row.entity_id === null || row.entity_name === null) throw new Error("Missing document owner");

    const groups = row.category === "worker" ? workers : machines;
    const group = groups.get(row.entity_id) ?? { id: row.entity_id, name: row.entity_name, documents: [] };
    group.documents.push(doc);
    groups.set(row.entity_id, group);
  }

  return {
    companyDocuments,
    workerDocuments: [...workers.values()],
    machineryDocuments: [...machines.values()],
    uploadedDocuments,
  };
};

// Measure the content without the bottom button, avoiding a self-triggering
// resize loop when the extra button would itself make the page scroll.
export const shouldShowBottomDownload = (contentBottom: number, viewportHeight: number): boolean =>
  contentBottom > viewportHeight + 1;
