import { createSupabaseServerClient } from "@/integrations/supabase/server";
import type { CollectionCompanyDocumentModel } from "@/types/construction-site";
import { getUserRoleName } from "@/lib/server/user";

import type { MachineryDocumentType } from "@/types/machinery";

import CreateCollectionDialog from "./create-collection-dialog";

export default async function CreateCollectionData({
  siteId,
}: {
  siteId: string;
}) {
  const role = await getUserRoleName();
  if (role !== "admin" && role !== "super_admin") return null;

  const supabase = await createSupabaseServerClient();

  const [companyDocsRes, workerDocTypesRes, machineryDocTypesRes] = await Promise.all([
    supabase
      .from("company_documents")
      .select<
        string,
        CollectionCompanyDocumentModel
      >("id, file_name, expiration_date, company_document_types(id, name)")
      .order("created_at", { ascending: false }),

    supabase.from("worker_document_types").select("id, name").order("name"),

    supabase
      .from("machinery_document_types")
      .select<string, Pick<MachineryDocumentType, "id" | "name">>("id, name")
      .order("name"),
  ]);

  if (companyDocsRes.error || workerDocTypesRes.error || machineryDocTypesRes.error) {
    throw new Error("Could not load collection document selections");
  }

  return (
    <CreateCollectionDialog
      companyDocuments={companyDocsRes.data ?? []}
      siteId={siteId}
      workerDocumentTypes={workerDocTypesRes.data ?? []}
      machineryDocumentTypes={machineryDocTypesRes.data ?? []}
    />
  );
}
