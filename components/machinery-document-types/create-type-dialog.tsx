"use client";

import { type FormEvent, useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";

import { createDocumentType } from "@/app/[locale]/machinery-document-types/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";

export default function CreateTypeDialog() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [isPending, startTransition] = useTransition();
  const t = useTranslations("machineryDocumentTypes.create");

  const handleOpenChange = (nextOpen: boolean) => {
    if (isPending) return;
    setOpen(nextOpen);
    if (!nextOpen) setName("");
  };

  const handleCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || isPending) return;

    startTransition(async () => {
      try {
        const result = await createDocumentType(name);
        if (!result.success) {
          toast.error(t(result.error));
          return;
        }

        toast.success(t("success"));
        setName("");
        setOpen(false);
      } catch {
        toast.error(t("error"));
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button className="gap-2">
          <Plus className="h-4 w-4" />
          {t("openDialogLabel")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription className="sr-only">
            {t("description")}
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={handleCreate}>
          <Input
            aria-label={t("placeholder")}
            disabled={isPending}
            placeholder={t("placeholder")}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />

          <DialogFooter>
            <Button
              disabled={isPending}
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
            >
              {t("cancel")}
            </Button>
            <Button disabled={!name.trim() || isPending} type="submit">
              {t("submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
