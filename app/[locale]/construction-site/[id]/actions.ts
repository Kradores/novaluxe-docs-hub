"use server";

import { revalidatePath } from "next/cache";

import { createSupabaseServerClient } from "@/integrations/supabase/server";
import { allRoutes } from "@/config/site";
import { isValidCollectionInput } from "@/lib/collection-selection";
import { isUuid } from "@/lib/machinery-documents";
import { getUserRoleName } from "@/lib/server/user";
import type { CreateCollectionInput, CreateCollectionResult } from "@/types/site-collection";
import { deleteFolder } from "@/lib/server/utils";

export const getConstructionSiteById = async (id: string) => {
  const supabase = await createSupabaseServerClient();

  const { data: site, error } = await supabase
    .from("construction_sites")
    .select<string, { id: string; name: string }>("id, name")
    .eq("id", id)
    .single();

  if (error) throw error;

  return site;
};

export const getValidWorkers = async (workerDocumentTypeIds: string[]) => {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from("workers")
    .select("id, full_name, worker_documents!inner(worker_document_type_id)")
    .in("worker_documents.worker_document_type_id", workerDocumentTypeIds)
    .or("expiration_date.is.null,expiration_date.gte.now()", {
      referencedTable: "worker_documents",
    });

  if (error) throw error.message;

  return data;
};

export const createCollection = async (
  input: CreateCollectionInput,
): Promise<CreateCollectionResult> => {
  if (!isValidCollectionInput(input)) {
    return { success: false, error: "errorInvalidInput" };
  }

  const role = await getUserRoleName();
  if (role !== "admin" && role !== "super_admin") {
    return { success: false, error: "errorForbidden" };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_document_collection", {
    p_site_id: input.siteId,
    p_name: input.name.trim(),
    p_expires_at: input.expiresAt.toISOString(),
    p_company_document_ids: input.companyDocumentIds,
    p_worker_document_type_ids: input.workerDocumentTypeIds,
    p_worker_ids: input.workerIds,
    p_machinery_document_type_ids: input.machineryDocumentTypeIds,
    p_machine_ids: input.machineIds,
    p_attachments_count: input.attachmentsCount,
  });

  if (error) {
    if (error.code === "42501") return { success: false, error: "errorForbidden" };
    if (error.code === "23503") return { success: false, error: "errorSelectionChanged" };

    if (error.code === "P0001") {
      switch (error.message) {
        case "COLLECTION_INVALID_INPUT":
          return { success: false, error: "errorInvalidInput" };
        case "COLLECTION_INCOMPLETE_WORKERS":
          return { success: false, error: "errorIncompleteWorkers" };
        case "COLLECTION_INCOMPLETE_MACHINERY":
          return { success: false, error: "errorIncompleteMachinery" };
        case "COLLECTION_EMPTY":
          return { success: false, error: "errorEmpty" };
        case "COLLECTION_SELECTION_CHANGED":
          return { success: false, error: "errorSelectionChanged" };
        case "COLLECTION_NO_VALID_COMPANY_DOCUMENTS":
          return { success: false, error: "errorNoValidCompanyDocuments" };
        case "COLLECTION_NO_VALID_WORKER_DOCUMENTS":
          return { success: false, error: "errorNoValidWorkerDocuments", name: error.details ?? "" };
        case "COLLECTION_NO_VALID_MACHINE_DOCUMENTS":
          return { success: false, error: "errorNoValidMachineDocuments", name: error.details ?? "" };
      }
    }

    return { success: false, error: "error" };
  }

  if (!isUuid(data)) return { success: false, error: "error" };
  // The dialog refreshes after uploading its attachments.
  return { success: true, collectionId: data };
};

export const deleteCollection = async (id: string) => {
  deleteCollectionRecord(id);
  deleteCollectionStorage(id);

  revalidatePath(`${allRoutes.constructionSite}/[id]`, "page");
};

export const deleteCollectionRecord = async (id: string) => {
  const supabase = await createSupabaseServerClient();

  const { error: zipError } = await supabase
    .from("zip_jobs")
    .delete()
    .eq("collection_id", id);

  if (zipError) throw zipError;

  const { error } = await supabase
    .from("document_collections")
    .delete()
    .eq("id", id);

  if (error) throw error;

  revalidatePath(`${allRoutes.constructionSite}/[id]`, "page");
};

export const deleteCollectionStorage = async (id: string) => {
  const supabase = await createSupabaseServerClient();

  await deleteFolder(
    "collection-uploaded-documents",
    `attachments/${id}`,
  );

  const { error: removeError } = await supabase.storage
    .from("documents")
    .remove([`collections/${id}.zip`]);

  if (removeError) throw removeError;
};

export async function triggerGenerateCollectionZip(collectionId: string) {
  if (!isUuid(collectionId)) throw new Error("Invalid collection");
  const role = await getUserRoleName();
  if (role !== "admin" && role !== "super_admin") throw new Error("Forbidden");

  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.from("zip_jobs").insert({
    collection_id: collectionId,
    status: "pending",
    progress: 0,
  });

  if (error) throw error;

  revalidatePath(`${allRoutes.constructionSite}/[id]`, "page");
}
