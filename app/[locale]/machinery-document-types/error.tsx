"use client";

import { startTransition } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { useRouter } from "@/config/i18n/navigation";

export default function ErrorBoundary({ reset }: { reset: () => void }) {
  const t = useTranslations("machineryDocumentTypes.loadError");
  const router = useRouter();

  const handleRetry = () => {
    startTransition(() => {
      router.refresh();
      reset();
    });
  };

  return (
    <div className="space-y-4" role="alert">
      <h2>{t("title")}</h2>
      <Button variant="outline" onClick={handleRetry}>
        {t("retry")}
      </Button>
    </div>
  );
}
