"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { deleteMachineryDocument } from "@/app/[locale]/machinery-documents/[id]/actions";
import { Button } from "@/components/ui/button";
import ConfirmDialog from "@/components/confirm-dialog";

type Props = {
  machineId: string;
  id: string;
  fileName: string;
};

export default function DeleteConfirmButton({ machineId, id, fileName }: Props) {
  const [isPending, startTransition] = useTransition();
  const t = useTranslations("machineryDocuments.delete");

  const handleDelete = () => {
    if (isPending) return;
    startTransition(async () => {
      try {
        const result = await deleteMachineryDocument(machineId, id);
        if (!result.success) {
          toast.error(t(result.error));
          return;
        }
        if (result.cleanupPending) {
          toast.warning(t("cleanupPending"));
        } else {
          toast.success(t("success"));
        }
      } catch {
        toast.error(t("error"));
      }
    });
  };

  return (
    <ConfirmDialog
      cancelLabel={t("cancel")}
      confirmLabel={t("confirm")}
      description={t("description", { name: fileName })}
      title={t("title")}
      onConfirm={handleDelete}
    >
      <Button
        aria-label={t("buttonLabel", { name: fileName })}
        className="text-destructive hover:bg-destructive/20"
        disabled={isPending}
        size="icon"
        type="button"
        variant="ghost"
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </ConfirmDialog>
  );
}
