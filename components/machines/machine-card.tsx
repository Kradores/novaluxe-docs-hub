import { Eye, Truck } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { Link } from "@/config/i18n/navigation";
import { allRoutes } from "@/config/site";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { MachineListItem } from "@/types/machinery";

import DeleteConfirmButton from "./delete-confirm-button";

type Props = {
  machine: MachineListItem;
  canManage: boolean;
};

export default async function MachineCard({ machine, canManage }: Props) {
  const t = await getTranslations("machines");

  return (
    <Card className="hover:shadow-sm transition">
      <CardContent className="flex items-center gap-3 p-4">
        <div className="shrink-0 rounded-xl bg-primary/10 p-3 text-primary">
          <Truck aria-hidden="true" className="h-6 w-6" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-medium truncate" title={machine.name}>
            {machine.name}
          </p>
          <p className="text-sm text-muted-foreground">
            {t("counter", { count: machine.document_count })}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button asChild size="icon" variant="ghost">
            <Link
              aria-label={t("view", { name: machine.name })}
              href={`${allRoutes.machineryDocuments}/${machine.id}`}
            >
              <Eye className="h-4 w-4" />
            </Link>
          </Button>
          {canManage && <DeleteConfirmButton id={machine.id} name={machine.name} />}
        </div>
      </CardContent>
    </Card>
  );
}
