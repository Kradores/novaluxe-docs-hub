import { getTranslations } from "next-intl/server";

import type { MachineryDocument } from "@/types/machinery";

import MachineryDocumentsTableClient from "./machinery-documents-table-client";

type Props = {
  data: MachineryDocument[];
  machineId: string;
  canManage: boolean;
  today: string;
};

export default async function MachineryDocumentsTable(props: Props) {
  const t = await getTranslations("machineryDocuments.table");

  return (
    <MachineryDocumentsTableClient
      {...props}
      labels={{
        documentType: t("headers.0"),
        fileName: t("headers.1"),
        createdAt: t("headers.2"),
        expirationDate: t("headers.3"),
        expirationStatus: t("headers.4"),
        actions: t("headers.5"),
        noResults: t("noResults"),
        sortByDocumentType: t("sortBy", { column: t("headers.0") }),
        sortByFileName: t("sortBy", { column: t("headers.1") }),
        sortByCreatedAt: t("sortBy", { column: t("headers.2") }),
        sortByExpirationDate: t("sortBy", { column: t("headers.3") }),
      }}
    />
  );
}
