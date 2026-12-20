"use server";

import { revalidatePath } from "next/cache";

import { allRoutes } from "@/config/site";
import { createSupabaseServerClient } from "@/integrations/supabase/server";
import { getUserRoleName } from "@/lib/server/user";
import type { MachineryDocumentType } from "@/types/machinery";

type ActionResult<TError extends string> =
  | { success: true }
  | { success: false; error: TError };

type CreateResult = ActionResult<
  "errorInvalidName" | "errorDuplicate" | "errorForbidden" | "error"
>;

type DeleteResult = ActionResult<
  "errorInUse" | "errorForbidden" | "errorNotFound" | "error"
>;

const canManageDocumentTypes = async () => {
  const role = await getUserRoleName();
  return role === "admin" || role === "super_admin";
};

const revalidateDocumentTypes = () => {
  revalidatePath(`/[locale]${allRoutes.machineryDocumentTypes}`, "page");
};

export const createDocumentType = async (
  name: string,
): Promise<CreateResult> => {
  if (typeof name !== "string" || !name.trim()) {
    return { success: false, error: "errorInvalidName" };
  }

  if (!(await canManageDocumentTypes())) {
    return { success: false, error: "errorForbidden" };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("machinery_document_types")
    .insert({ name: name.trim() });

  if (error) {
    if (error.code === "23505") {
      return { success: false, error: "errorDuplicate" };
    }
    if (error.code === "42501") {
      return { success: false, error: "errorForbidden" };
    }
    return { success: false, error: "error" };
  }

  revalidateDocumentTypes();
  return { success: true };
};

export const deleteDocumentType = async (id: string): Promise<DeleteResult> => {
  if (typeof id !== "string" || !id.trim()) {
    return { success: false, error: "errorNotFound" };
  }

  if (!(await canManageDocumentTypes())) {
    return { success: false, error: "errorForbidden" };
  }

  const supabase = await createSupabaseServerClient();

  // The database FKs protect types used by either documents or collections,
  // including references created concurrently with this deletion.
  const { data, error } = await supabase
    .from("machinery_document_types")
    .delete()
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) {
    if (error.code === "23503") {
      return { success: false, error: "errorInUse" };
    }
    if (error.code === "42501") {
      return { success: false, error: "errorForbidden" };
    }
    if (error.code === "22P02") {
      return { success: false, error: "errorNotFound" };
    }
    return { success: false, error: "error" };
  }

  // RLS can silently hide rows from DELETE; never report success for zero rows.
  if (!data) return { success: false, error: "errorNotFound" };

  revalidateDocumentTypes();
  return { success: true };
};

export const getDocumentTypes = async (): Promise<MachineryDocumentType[]> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("machinery_document_types")
    .select<string, MachineryDocumentType>("id, name, created_at")
    .order("created_at", { ascending: false });

  if (error) throw new Error("Could not load machinery document types");

  return data ?? [];
};
