import { getTranslations } from "next-intl/server";

import CreateTypeDialog from "@/components/machinery-document-types/create-type-dialog";
import DocumentTypesTable from "@/components/machinery-document-types/document-types-table";
import PageHeader from "@/components/page-header";
import { allRoutes } from "@/config/site";
import { getUserRoleName } from "@/lib/server/user";

import { getDocumentTypes } from "./actions";

export default async function Page() {
  const [t, data, role] = await Promise.all([
    getTranslations("machineryDocumentTypes"),
    getDocumentTypes(),
    getUserRoleName(),
  ]);
  const canManage = role === "admin" || role === "super_admin";

  return (
    <div className="min-h-screen bg-gradient-bg">
      <div className="space-y-10">
        <PageHeader
          action={canManage ? <CreateTypeDialog /> : undefined}
          backTo={allRoutes.home}
          title={t("title")}
        />
        <DocumentTypesTable canManage={canManage} data={data} />
      </div>
    </div>
  );
}
