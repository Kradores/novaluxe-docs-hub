import { getTranslations } from "next-intl/server";

import { isRoleUser } from "@/lib/server/user";

import { WorkerDocumentModel } from "@/types/worker";
import WorkerDocumentsTableClient from "./worker-documents-table-client";

type Props = {
  data: WorkerDocumentModel[];
};

export default async function WorkerDocumentsTable({ data }: Props) {
  const t = await getTranslations("workerDocuments.table");
  const isUser = await isRoleUser();

  return (
    <WorkerDocumentsTableClient
      data={data}
      isUser={isUser}
      labels={{
        companyDocumentType: t("headers.0"),
        fileName: t("headers.1"),
        createdAt: t("headers.2"),
        expirationDate: t("headers.3"),
        expirationStatus: t("headers.4"),
        actions: t("headers.5"),
        noResults: t("noResults"),
      }}
    />
  );
}