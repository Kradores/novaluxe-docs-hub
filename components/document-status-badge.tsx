"use client";

import { useTranslations } from "next-intl";

import { getCalendarDocumentStatus, getDocumentStatus } from "@/lib/document-status";
import { Badge } from "@/components/ui/badge";

export default function DocumentStatusBadge({
  expirationDate,
  referenceDate,
}: {
  expirationDate: string | null;
  referenceDate?: string;
}) {
  const status = referenceDate
    ? getCalendarDocumentStatus(expirationDate, referenceDate)
    : getDocumentStatus(expirationDate);
  const t = useTranslations("common");
  return (
    <Badge
      variant={
        status === "expired"
          ? "destructive"
          : status === "active"
            ? "success"
            : "secondary"
      }
    >
      {t(status)}
    </Badge>
  );
}

export function ExpiredDocumentStatusBadge({
  expirationDate,
}: {
  expirationDate: string | null;
}) {
  const status = getDocumentStatus(expirationDate);
  const t = useTranslations("common");
  if (status !== "expired") return <></>;

  return (
    <Badge
      variant={"destructive"}
    >
      {t(status)}
    </Badge>
  );
}
