"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { deleteDocumentType } from "@/app/[locale]/machinery-document-types/actions";
import { Button } from "@/components/ui/button";
import ConfirmDialog from "@/components/confirm-dialog";

type Props = {
  id: string;
  name: string;
};

export default function DeleteTypeButton({ id, name }: Props) {
  const [isPending, startTransition] = useTransition();
  const t = useTranslations("machineryDocumentTypes.delete");

  const handleDelete = () => {
    if (isPending) return;

    startTransition(async () => {
      try {
        const result = await deleteDocumentType(id);
        if (!result.success) {
          toast.error(t(result.error));
          return;
        }

        toast.success(t("success"));
      } catch {
        toast.error(t("error"));
      }
    });
  };

  return (
    <ConfirmDialog
      cancelLabel={t("cancel")}
      confirmLabel={t("confirm")}
      description={t("description", { name })}
      title={t("title")}
      onConfirm={handleDelete}
    >
      <Button
        aria-label={t("buttonLabel", { name })}
        className="text-destructive hover:bg-destructive/20"
        disabled={isPending}
        size="sm"
        type="button"
        variant="ghost"
      >
        <Trash2 className="h-4 w-4 text-destructive" />
      </Button>
    </ConfirmDialog>
  );
}
