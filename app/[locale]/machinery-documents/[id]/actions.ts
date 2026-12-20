"use server";

import { revalidatePath } from "next/cache";

import { allRoutes } from "@/config/site";
import { createSupabaseServerClient } from "@/integrations/supabase/server";
import { isMachineryObjectPath, isUuid, isValidMachineryDocument } from "@/lib/machinery-documents";
import { getUserRoleName } from "@/lib/server/user";
import type { Machine, MachineWithDocuments, NewMachineryDocument } from "@/types/machinery";

type UploadResult =
  | { success: true }
  | { success: false; error: "errorInvalidInput" | "errorDuplicate" | "errorUnavailable" | "errorForbidden" | "errorStorage" | "error" };

type DeleteResult =
  | { success: true; cleanupPending: boolean }
  | { success: false; error: "errorForbidden" | "errorNotFound" | "error" };

type DownloadResult =
  | { success: true; url: string }
  | { success: false; error: "errorNotFound" | "errorForbidden" | "error" };

type StoredDocument = {
  machinery_document_type_id: string;
  file_path: string;
  file_name: string;
};

const canManageDocuments = async () => {
  const role = await getUserRoleName();
  return role === "admin" || role === "super_admin";
};

const revalidateMachineDocuments = () => {
  revalidatePath(`/[locale]${allRoutes.machineryDocuments}/[id]`, "page");
  revalidatePath(`/[locale]${allRoutes.machineryDocuments}`, "page");
};

export const getMachineById = async (id: string): Promise<Machine | null> => {
  if (!isUuid(id)) return null;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("machines")
    .select<string, Machine>("id, name, created_at")
    .eq("id", id)
    .maybeSingle();

  if (error) throw new Error("Could not load machine");
  return data;
};

export const getMachineWithDocumentsById = async (
  id: string,
): Promise<MachineWithDocuments | null> => {
  if (!isUuid(id)) return null;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("machines")
    .select<string, MachineWithDocuments>(
      "id, name, created_at, machinery_documents(*, machinery_document_types(id, name))",
    )
    .eq("id", id)
    .maybeSingle();

  if (error) throw new Error("Could not load machine documents");
  return data;
};

export const insertMachineryDocument = async (
  input: NewMachineryDocument,
): Promise<UploadResult> => {
  if (!isValidMachineryDocument(input)) {
    return { success: false, error: "errorInvalidInput" };
  }

  if (!(await canManageDocuments())) {
    return { success: false, error: "errorForbidden" };
  }

  const supabase = await createSupabaseServerClient();
  const { data: object, error: storageError } = await supabase.storage
    .from("documents")
    .info(input.file_path);

  if (storageError || !object || Number(object.size) !== input.file_size) {
    return { success: false, error: "errorStorage" };
  }

  // Whitelist fields rather than inserting an arbitrary client object.
  const { error } = await supabase.from("machinery_documents").insert({
    machine_id: input.machine_id,
    machinery_document_type_id: input.machinery_document_type_id,
    file_path: input.file_path,
    file_name: input.file_name,
    file_type: input.file_type,
    file_size: input.file_size,
    expiration_date: input.expiration_date,
  });

  if (error) {
    if (error.code === "23505") return { success: false, error: "errorDuplicate" };
    if (error.code === "23503") return { success: false, error: "errorUnavailable" };
    if (error.code === "42501") return { success: false, error: "errorForbidden" };
    return { success: false, error: "error" };
  }

  revalidateMachineDocuments();
  return { success: true };
};

export const deleteMachineryDocument = async (
  machineId: string,
  documentId: string,
): Promise<DeleteResult> => {
  if (!isUuid(machineId) || !isUuid(documentId)) {
    return { success: false, error: "errorNotFound" };
  }

  if (!(await canManageDocuments())) {
    return { success: false, error: "errorForbidden" };
  }

  const supabase = await createSupabaseServerClient();

  // Delete metadata first, and only remove the path returned by that delete.
  const { data, error } = await supabase
    .from("machinery_documents")
    .delete()
    .eq("machine_id", machineId)
    .eq("id", documentId)
    .select<string, StoredDocument>("machinery_document_type_id, file_path, file_name")
    .maybeSingle();

  if (error) {
    return {
      success: false,
      error: error.code === "42501" ? "errorForbidden" : "error",
    };
  }
  if (!data) return { success: false, error: "errorNotFound" };

  let cleanupPending = true;
  if (isMachineryObjectPath(data.file_path, machineId, data.machinery_document_type_id, data.file_name)) {
    try {
      const { error: removeError } = await supabase.storage
        .from("documents")
        .remove([data.file_path]);
      cleanupPending = Boolean(removeError);
    } catch {
      // The M1 scheduled cleaner will remove an unreferenced file later.
    }
  }

  revalidateMachineDocuments();
  return { success: true, cleanupPending };
};

export const getSignedDocumentUrl = async (
  machineId: string,
  documentId: string,
): Promise<DownloadResult> => {
  if (!isUuid(machineId) || !isUuid(documentId)) {
    return { success: false, error: "errorNotFound" };
  }

  const role = await getUserRoleName();
  if (role !== "user" && role !== "admin" && role !== "super_admin") {
    return { success: false, error: "errorForbidden" };
  }

  const supabase = await createSupabaseServerClient();
  const { data: document, error } = await supabase
    .from("machinery_documents")
    .select<string, StoredDocument>("machinery_document_type_id, file_path, file_name")
    .eq("machine_id", machineId)
    .eq("id", documentId)
    .maybeSingle();

  if (error) return { success: false, error: "error" };
  if (!document) return { success: false, error: "errorNotFound" };
  if (!isMachineryObjectPath(document.file_path, machineId, document.machinery_document_type_id, document.file_name)) {
    return { success: false, error: "error" };
  }

  const expiresIn = Number.parseInt(process.env.MAX_SECONDS_FILE_DOWNLOAD ?? "60", 10);
  const { data, error: signingError } = await supabase.storage
    .from("documents")
    .createSignedUrl(
      document.file_path,
      Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 60,
      { download: document.file_name },
    );

  if (signingError || !data?.signedUrl) return { success: false, error: "error" };

  return {
    success: true,
    url: data.signedUrl.replace(process.env.SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_URL!),
  };
};
