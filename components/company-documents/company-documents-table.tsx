import { getTranslations } from "next-intl/server";

import { isRoleUser } from "@/lib/server/user";

import CompanyDocumentsTableClient from "./company-documents-table-client";
import { CompanyDocumentModel } from "@/types/company-documents";

type Props = {
  data: CompanyDocumentModel[];
};

export default async function CompanyDocumentsTable({ data }: Props) {
  const t = await getTranslations("companyDocuments.table");
  const isUser = await isRoleUser();

  return (
    <CompanyDocumentsTableClient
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