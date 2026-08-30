import { getTranslations } from "next-intl/server";

import { isRoleUser } from "@/lib/server/user";

import DocumentTypesTableClient from "./document-types-table-client";

export type DocumentType = {
  id: string;
  name: string;
  created_at: string;
};

type Props = {
  data: DocumentType[];
};

export default async function DocumentTypesTable({ data }: Props) {
  const t = await getTranslations("workerDocumentTypes.table");
  const isUser = await isRoleUser();

  return (
    <DocumentTypesTableClient
      data={data}
      isUser={isUser}
      labels={{
        name: t("headers.0"),
        createdAt: t("headers.1"),
        actions: t("headers.2"),
        noResults: t("noResults"),
      }}
    />
  );
}
