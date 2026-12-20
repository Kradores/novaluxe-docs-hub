"use server";

import { revalidatePath } from "next/cache";

import { allRoutes } from "@/config/site";
import { createSupabaseServerClient } from "@/integrations/supabase/server";
import { isUuid } from "@/lib/machinery-documents";
import { getUserRoleName } from "@/lib/server/user";
import type { Machine, MachineListItem } from "@/types/machinery";

type MachineListRow = Machine & {
  machinery_documents: { count: number }[];
};

type CreateResult =
  | { success: true }
  | { success: false; error: "errorInvalidName" | "errorForbidden" | "error" };

type DeleteResult =
  | { success: true }
  | { success: false; error: "errorInUse" | "errorForbidden" | "errorNotFound" | "error" };

const canManageMachines = async () => {
  const role = await getUserRoleName();
  return role === "admin" || role === "super_admin";
};

const revalidateMachines = () => {
  revalidatePath(`/[locale]${allRoutes.machineryDocuments}`, "page");
};

export const getMachines = async (): Promise<MachineListItem[]> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("machines")
    .select<string, MachineListRow>("id, name, created_at, machinery_documents(count)")
    .order("name")
    .order("id");

  if (error) throw new Error("Could not load machines");

  return (data ?? []).map(({ machinery_documents, ...machine }) => ({
    ...machine,
    document_count: machinery_documents?.[0]?.count ?? 0,
  }));
};

export const createMachine = async (name: string): Promise<CreateResult> => {
  if (typeof name !== "string" || !name.trim()) {
    return { success: false, error: "errorInvalidName" };
  }

  if (!(await canManageMachines())) {
    return { success: false, error: "errorForbidden" };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("machines").insert({ name: name.trim() });

  if (error) {
    return {
      success: false,
      error: error.code === "42501" ? "errorForbidden" : "error",
    };
  }

  revalidateMachines();
  return { success: true };
};

export const deleteMachine = async (id: string): Promise<DeleteResult> => {
  if (!isUuid(id)) return { success: false, error: "errorNotFound" };

  if (!(await canManageMachines())) {
    return { success: false, error: "errorForbidden" };
  }

  const supabase = await createSupabaseServerClient();

  // The FK restricts machines referenced by collections. On success, cascaded
  // metadata deletes are audited and the M1 cleaner removes orphaned files.
  const { data, error } = await supabase
    .from("machines")
    .delete()
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) {
    if (error.code === "23503") return { success: false, error: "errorInUse" };
    if (error.code === "42501") return { success: false, error: "errorForbidden" };
    return { success: false, error: "error" };
  }

  if (!data) return { success: false, error: "errorNotFound" };

  revalidateMachines();
  revalidatePath(`/[locale]${allRoutes.machineryDocuments}/[id]`, "page");
  return { success: true };
};
