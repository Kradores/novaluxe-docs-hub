import { getTranslations } from "next-intl/server";

import PageHeader from "@/components/page-header";
import CreateMachineDialog from "@/components/machines/create-machine-dialog";
import MachinesSection from "@/components/machines/machines-section";
import { allRoutes } from "@/config/site";
import { getUserRoleName } from "@/lib/server/user";

import { getMachines } from "./actions";

export default async function Page() {
  const [t, machines, role] = await Promise.all([
    getTranslations("machines"),
    getMachines(),
    getUserRoleName(),
  ]);
  const canManage = role === "admin" || role === "super_admin";

  return (
    <>
      <PageHeader
        action={canManage ? <CreateMachineDialog /> : undefined}
        backTo={allRoutes.home}
        title={t("title")}
      />
      <MachinesSection canManage={canManage} machines={machines} />
    </>
  );
}
