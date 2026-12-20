import { notFound } from "next/navigation";

import PageHeader from "@/components/page-header";
import UploadDialog from "@/components/machinery-documents/upload-dialog";
import MachineryDocumentsTable from "@/components/machinery-documents/machinery-documents-table";
import { allRoutes } from "@/config/site";
import { getUserRoleName } from "@/lib/server/user";
import { getTodayUtc } from "@/lib/machinery-documents";
import { getDocumentTypes } from "@/app/[locale]/machinery-document-types/actions";

import { getMachineWithDocumentsById } from "./actions";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [machine, role] = await Promise.all([
    getMachineWithDocumentsById(id),
    getUserRoleName(),
  ]);

  if (!machine) notFound();

  const canManage = role === "admin" || role === "super_admin";
  const documents = machine.machinery_documents ?? [];
  const ownedTypeIds = new Set(documents.map((doc) => doc.machinery_document_type_id));
  const types = canManage ? await getDocumentTypes() : [];
  const availableTypes = types.filter((type) => !ownedTypeIds.has(type.id));

  return (
    <div className="min-h-screen bg-gradient-bg">
      <div className="space-y-10">
        <PageHeader
          action={canManage ? (
            <UploadDialog documentTypes={availableTypes} machineId={machine.id} />
          ) : undefined}
          backTo={allRoutes.machineryDocuments}
          title={machine.name}
        />
        <MachineryDocumentsTable
          canManage={canManage}
          data={documents}
          machineId={machine.id}
          today={getTodayUtc()}
        />
      </div>
    </div>
  );
}
