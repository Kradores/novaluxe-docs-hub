import type { CollectionMachine, CreateCollectionInput } from "@/types/site-collection";
import { isUuid } from "@/lib/machinery-documents";

const isUuidArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isUuid);

export const isValidCollectionInput = (value: unknown): value is CreateCollectionInput => {
  if (!value || typeof value !== "object") return false;
  const input = value as Partial<CreateCollectionInput>;
  return (
    isUuid(input.siteId) &&
    typeof input.name === "string" &&
    input.name.trim().length > 0 &&
    input.expiresAt instanceof Date &&
    Number.isFinite(input.expiresAt.getTime()) &&
    input.expiresAt.getTime() > Date.now() &&
    isUuidArray(input.companyDocumentIds) &&
    isUuidArray(input.workerDocumentTypeIds) &&
    isUuidArray(input.workerIds) &&
    isUuidArray(input.machineryDocumentTypeIds) &&
    isUuidArray(input.machineIds) &&
    typeof input.attachmentsCount === "number" &&
    Number.isInteger(input.attachmentsCount) &&
    input.attachmentsCount >= 0 &&
    input.attachmentsCount <= 2147483647
  );
};

export const getMachineDocumentWarnings = (
  machine: CollectionMachine,
  selectedTypeIds: string[],
  referenceDate: string,
) => {
  const selectedTypes = new Set(selectedTypeIds);
  const matchingDocuments = machine.machinery_documents.filter((document) =>
    selectedTypes.has(document.machinery_document_type_id),
  );
  const ownedTypes = new Set(matchingDocuments.map((document) => document.machinery_document_type_id));
  return {
    missing: selectedTypes.size - ownedTypes.size,
    expired: matchingDocuments.filter(
      (document) => document.expiration_date !== null && document.expiration_date < referenceDate,
    ).length,
  };
};

export const getValidSelectedIds = (
  entities: { id: string }[],
  selectedIds: string[],
): string[] => {
  const eligibleIds = new Set(entities.map((entity) => entity.id));
  return selectedIds.filter((id) => eligibleIds.has(id));
};
