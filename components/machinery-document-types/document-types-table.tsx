import { getTranslations } from "next-intl/server";

import type { MachineryDocumentType } from "@/types/machinery";

import DocumentTypesTableClient from "./document-types-table-client";

type Props = {
  data: MachineryDocumentType[];
  canManage: boolean;
};

export default async function DocumentTypesTable({ data, canManage }: Props) {
  const t = await getTranslations("machineryDocumentTypes.table");

  return (
    <DocumentTypesTableClient
      canManage={canManage}
      data={data}
      labels={{
        name: t("headers.0"),
        createdAt: t("headers.1"),
        actions: t("headers.2"),
        noResults: t("noResults"),
        sortByName: t("sortBy", { column: t("headers.0") }),
        sortByCreatedAt: t("sortBy", { column: t("headers.1") }),
      }}
    />
  );
}
