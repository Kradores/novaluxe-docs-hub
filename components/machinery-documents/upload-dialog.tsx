"use client";

import { type FormEvent, useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { insertMachineryDocument } from "@/app/[locale]/machinery-documents/[id]/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SelectContent,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { createSupabaseBrowserClient } from "@/integrations/supabase/client";
import { uploadFileTus } from "@/lib/upload-tus";
import { sanitize } from "@/lib/utils";
import { getMachineryFileName } from "@/lib/machinery-documents";
import { useRouter } from "@/config/i18n/navigation";
import type { MachineryDocumentType } from "@/types/machinery";

type Props = {
  machineId: string;
  documentTypes: MachineryDocumentType[];
};

export default function UploadDialog({ machineId, documentTypes }: Props) {
  const t = useTranslations("machineryDocuments.upload");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typeId, setTypeId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [expirationDate, setExpirationDate] = useState("");
  const [progress, setProgress] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const uploadingRef = useRef(false);
  const selectedType = documentTypes.some((type) => type.id === typeId);

  const resetForm = () => {
    setTypeId("");
    setFile(null);
    setExpirationDate("");
    setProgress(0);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (uploadingRef.current) return;
    setOpen(nextOpen);
    if (!nextOpen) resetForm();
  };

  const handleUpload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (uploadingRef.current || !selectedType || !file) return;
    if (file.size <= 0) {
      toast.error(t("errorEmptyFile"));
      return;
    }

    uploadingRef.current = true;
    setIsUploading(true);
    setProgress(0);

    try {
      // Keep the same sanitized filename convention as worker uploads.
      const fileName = getMachineryFileName(sanitize(file.name));
      const objectPath = `machinery/${machineId}/${typeId}/${crypto.randomUUID()}-${fileName}`;

      await uploadFileTus({
        supabase: createSupabaseBrowserClient(),
        file,
        bucket: "documents",
        objectPath,
        onProgress: setProgress,
      });

      const result = await insertMachineryDocument({
        machine_id: machineId,
        machinery_document_type_id: typeId,
        file_path: objectPath,
        file_name: fileName,
        file_type: file.type || "application/octet-stream",
        file_size: file.size,
        expiration_date: expirationDate || null,
      });

      // Never remove a file after an ambiguous insert result. The deployed
      // M1 cleaner safely removes files with no corresponding reference.
      if (!result.success) {
        toast.error(t(result.error));
        if (result.error === "errorDuplicate" || result.error === "errorUnavailable") router.refresh();
        return;
      }

      toast.success(t("success"));
      resetForm();
      setOpen(false);
    } catch {
      toast.error(t("error"));
    } finally {
      uploadingRef.current = false;
      setIsUploading(false);
      setProgress(0);
    }
  };

  if (!documentTypes.length && !open) {
    return <p className="text-sm text-muted-foreground">{t("noAvailableTypes")}</p>;
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>{t("openDialogLabel")}</Button>
      </DialogTrigger>
      <DialogContent className="min-w-0" showCloseButton={!isUploading}>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <form className="min-w-0 space-y-4" onSubmit={handleUpload}>
          <div className="space-y-2">
            <Label htmlFor="machinery-document-type">{t("documentType")}</Label>
            <Select disabled={isUploading} value={selectedType ? typeId : ""} onValueChange={setTypeId}>
              <SelectTrigger id="machinery-document-type" className="w-full min-w-0">
                <SelectValue placeholder={t("selectType")} />
              </SelectTrigger>
              <SelectContent className="max-h-[min(24rem,var(--radix-select-content-available-height))]">
                {documentTypes.map((type) => (
                  <SelectItem key={type.id} value={type.id}>
                    {type.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="machinery-expiration-date">{t("expirationDate")}</Label>
            <Input
              disabled={isUploading}
              id="machinery-expiration-date"
              type="date"
              value={expirationDate}
              onChange={(event) => setExpirationDate(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="machinery-file">{t("file")}</Label>
            <Input
              className="min-w-0 max-w-full"
              disabled={isUploading}
              id="machinery-file"
              type="file"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </div>

          {isUploading && (
            <div className="space-y-2" role="status">
              <p className="text-sm text-muted-foreground">
                {progress < 100 ? t("progress", { progress }) : t("saving")}
              </p>
              <Progress aria-label={t("progressLabel")} value={progress} />
            </div>
          )}

          <DialogFooter>
            <Button
              disabled={isUploading}
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
            >
              {t("cancel")}
            </Button>
            <Button disabled={!selectedType || !file || isUploading} type="submit">
              {isUploading ? <Spinner /> : t("submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
