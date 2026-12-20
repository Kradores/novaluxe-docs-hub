import { getTranslations } from "next-intl/server";

import type { MachineListItem } from "@/types/machinery";

import MachineCard from "./machine-card";

type Props = {
  machines: MachineListItem[];
  canManage: boolean;
};

export default async function MachinesSection({ machines, canManage }: Props) {
  const t = await getTranslations("machines");

  if (!machines.length) {
    return (
      <p className="rounded-lg bg-secondary/40 py-6 text-center text-sm text-muted-foreground">
        {t("noMachines")}
      </p>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {machines.map((machine) => (
        <MachineCard key={machine.id} canManage={canManage} machine={machine} />
      ))}
    </div>
  );
}
