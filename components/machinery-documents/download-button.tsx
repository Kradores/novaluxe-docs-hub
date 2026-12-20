"use client";

import { useTransition } from "react";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { getSignedDocumentUrl } from "@/app/[locale]/machinery-documents/[id]/actions";
import { Button } from "@/components/ui/button";

type Props = {
  machineId: string;
  documentId: string;
  fileName: string;
};

export default function DownloadButton({ machineId, documentId, fileName }: Props) {
  const [isPending, startTransition] = useTransition();
  const t = useTranslations("machineryDocuments.download");

  const handleDownload = () => {
    if (isPending) return;
    startTransition(async () => {
      try {
        const result = await getSignedDocumentUrl(machineId, documentId);
        if (!result.success) {
          toast.error(t(result.error));
          return;
        }
        const link = window.document.createElement("a");
        link.href = result.url;
        link.download = fileName;
        window.document.body.appendChild(link);
        link.click();
        link.remove();
      } catch {
        toast.error(t("error"));
      }
    });
  };

  return (
    <Button
      aria-label={t("buttonLabel", { name: fileName })}
      disabled={isPending}
      size="icon"
      type="button"
      variant="ghost"
      onClick={handleDownload}
    >
      <Download className="h-4 w-4" />
    </Button>
  );
}
