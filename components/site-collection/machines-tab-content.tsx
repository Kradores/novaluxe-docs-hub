"use client";

import { AlertCircle, AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";

import { Checkbox } from "@/components/ui/checkbox";
import { getMachineDocumentWarnings } from "@/lib/collection-selection";
import { getTodayUtc } from "@/lib/machinery-documents";
import type { CollectionMachine } from "@/types/site-collection";

type Props = {
  machines: CollectionMachine[];
  selectedTypeIds: string[];
  selectedMachineIds: string[];
  onToggleMachine: (id: string) => void;
  disabled: boolean;
};

export default function MachinesTabContent({
  machines,
  selectedTypeIds,
  selectedMachineIds,
  onToggleMachine,
  disabled,
}: Props) {
  const t = useTranslations("constructionSiteDetail.create.tabs.machines");
  const today = getTodayUtc();

  if (selectedTypeIds.length === 0 || machines.length === 0) {
    return (
      <p className="p-2 text-sm text-muted-foreground">
        {t(selectedTypeIds.length === 0 ? "selectTypes" : "noMachines")}
      </p>
    );
  }

  return (
    <>
      {machines.map((machine) => {
        const { missing, expired } = getMachineDocumentWarnings(machine, selectedTypeIds, today);
        return (
          <label
            key={machine.id}
            className="flex flex-wrap items-center gap-3 rounded p-2 hover:bg-muted cursor-pointer"
          >
            <Checkbox
              checked={selectedMachineIds.includes(machine.id)}
              disabled={disabled}
              onCheckedChange={() => onToggleMachine(machine.id)}
            />
            <span className="min-w-0 flex-1 break-words text-sm">{machine.name}</span>
            {missing > 0 && (
              <span className="flex items-center gap-1 text-xs text-amber-500">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {t("missing", { count: missing })}
              </span>
            )}
            {expired > 0 && (
              <span className="flex items-center gap-1 text-xs text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {t("expired", { count: expired })}
              </span>
            )}
          </label>
        );
      })}
    </>
  );
}
