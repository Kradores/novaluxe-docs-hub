"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { shouldShowBottomDownload } from "@/lib/share-collection";
import type { CollectionZipStatus, ShareZipStatus } from "@/types/site-collection";
import { getZipDownloadUrl, getZipStatus } from "@/app/(public)/[locale]/share/[token]/actions";

type Props = {
  token: string;
  initialStatus: CollectionZipStatus;
  children: ReactNode;
};

export function CheckAndDownloadButton({ token, initialStatus, children }: Props) {
  const t = useTranslations("share");
  const [status, setStatus] = useState<ShareZipStatus>(initialStatus);
  const [isPending, startTransition] = useTransition();
  const [showBottom, setShowBottom] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;

    const handleResize = () => {
      const contentBottom = content.getBoundingClientRect().bottom + window.scrollY;
      setShowBottom(shouldShowBottomDownload(contentBottom, window.innerHeight));
    };

    handleResize();
    const observer = new ResizeObserver(handleResize);
    observer.observe(content);
    window.addEventListener("resize", handleResize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  const handleCheck = () => {
    startTransition(async () => {
      try {
        setStatus(await getZipStatus(token));
      } catch {
        setStatus("error");
      }
    });
  };

  const handleDownload = () => {
    startTransition(async () => {
      try {
        // Always revalidate the token, expiry and ZIP readiness before signing.
        const result = await getZipDownloadUrl(token);
        if (!result.success) {
          setStatus(result.status);
          toast.error(t("downloadError"));
          return;
        }

        const link = document.createElement("a");
        link.href = result.url;
        link.download = "";
        link.referrerPolicy = "no-referrer";
        link.rel = "noreferrer";
        document.body.appendChild(link);
        link.click();
        link.remove();
      } catch {
        toast.error(t("downloadError"));
      }
    });
  };

  const downloadButton = (
    <Button
      size="lg"
      className="h-14 w-full max-w-sm whitespace-normal text-base font-semibold sm:h-16 sm:text-lg [&_svg]:size-5"
      disabled={isPending}
      onClick={handleDownload}
    >
      {isPending ? <Spinner /> : <Download aria-hidden="true" />}
      {isPending ? t("downloading") : t("downloadAll")}
    </Button>
  );

  const isUnavailable = status === "notFound" || status === "expired";

  return (
    <div className="mx-auto w-full max-w-4xl">
      <div ref={contentRef} className="space-y-6 px-4 py-8 sm:px-10 sm:py-10">
        <div className="flex flex-col items-center gap-3">
          {status === "ready" ? (
            downloadButton
          ) : (
            <>
              <p className="text-center text-sm text-muted-foreground" role="status">
                {t(`zipStatus.${status}`)}
              </p>
              {!isUnavailable && (
                <Button variant="secondary" disabled={isPending} onClick={handleCheck}>
                  {isPending && <Spinner />}
                  {t("checkAgain")}
                </Button>
              )}
            </>
          )}
        </div>

        {/* Once a recheck reports expiry/deletion, stop displaying the preview. */}
        {!isUnavailable && children}
      </div>
      {status === "ready" && showBottom && (
        <div className="flex justify-center px-4 pb-8 sm:pb-10">
          {downloadButton}
        </div>
      )}
    </div>
  );
}
