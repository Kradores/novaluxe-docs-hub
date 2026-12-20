import type { Metadata } from "next";
import { connection } from "next/server";
import { FileText } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { CheckAndDownloadButton } from "@/components/site-collection/check-collection-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ShareDocument, ShareDocumentGroup } from "@/types/site-collection";
import { getCollectionPreview } from "./actions";

// A bearer-token page should not be indexed or leak the token via a referrer.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Props = { params: Promise<{ token: string }> };

const DocumentCard = ({ title, children }: { title: string; children: ReactNode }) => (
  <Card className="bg-card border-border">
    <CardHeader>
      <CardTitle className="flex items-center gap-2 font-serif text-lg text-foreground">
        <FileText className="h-5 w-5 shrink-0 text-primary" />
        {title}
      </CardTitle>
    </CardHeader>
    <CardContent>{children}</CardContent>
  </Card>
);

const DocumentItem = ({ documentType, fileName }: { documentType?: string; fileName: string }) => (
  <li className="flex min-w-0 items-center gap-3 rounded-lg bg-secondary/30 p-3">
    <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
    <div className="min-w-0 flex-1">
      {documentType && (
        <p className="truncate text-sm font-medium text-foreground" title={documentType}>
          {documentType}
        </p>
      )}
      <p className="truncate text-sm text-muted-foreground" title={fileName}>{fileName}</p>
    </div>
  </li>
);

const DocumentList = ({ documents }: { documents: ShareDocument[] }) => (
  <ul className="space-y-2">
    {documents.map((doc) => (
      <DocumentItem key={doc.id} documentType={doc.documentType} fileName={doc.fileName} />
    ))}
  </ul>
);

const GroupList = ({ groups }: { groups: ShareDocumentGroup[] }) => (
  <div className="space-y-4">
    {groups.map((group) => (
      <div key={group.id} className="flex min-w-0 flex-col gap-3 rounded-lg border border-secondary p-3">
        <p className="break-words font-serif text-foreground">{group.name}</p>
        <DocumentList documents={group.documents} />
      </div>
    ))}
  </div>
);

export default async function ShareCollectionPage({ params }: Props) {
  await connection();
  const t = await getTranslations("share");
  const { token } = await params;
  // This request loads both the preview and current ZIP status automatically.
  const result = await getCollectionPreview(token);

  if (result.status !== "available") {
    return (
      <section className="mx-auto w-full max-w-xl p-8 text-center" role="status">
        <h1 className="font-serif text-xl font-semibold">
          {t(result.status === "expired" ? "collectionExpired" :
            result.status === "notFound" ? "collectionNotFound" : "loadError")}
        </h1>
        {result.status === "expired" && (
          <p className="mt-3 text-sm text-muted-foreground">{t("collectionExpiredDescription")}</p>
        )}
      </section>
    );
  }

  const { preview } = result;
  const isEmpty = !preview.companyDocuments.length && !preview.workerDocuments.length &&
    !preview.machineryDocuments.length && !preview.uploadedDocuments.length;

  return (
    <section className="min-h-screen w-full min-w-0 bg-background">
      <CheckAndDownloadButton key={token} token={token} initialStatus={result.zipStatus}>
        <h1 className="break-words text-center font-serif text-2xl font-semibold">{result.name}</h1>
        {isEmpty && <p className="text-center text-sm text-muted-foreground">{t("noDocuments")}</p>}
        {!!preview.companyDocuments.length && (
          <DocumentCard title={t("company.title")}>
            <DocumentList documents={preview.companyDocuments} />
          </DocumentCard>
        )}
        {!!preview.workerDocuments.length && (
          <DocumentCard title={t("workers.title")}>
            <GroupList groups={preview.workerDocuments} />
          </DocumentCard>
        )}
        {!!preview.machineryDocuments.length && (
          <DocumentCard title={t("machinery.title")}>
            <GroupList groups={preview.machineryDocuments} />
          </DocumentCard>
        )}
        {!!preview.uploadedDocuments.length && (
          <DocumentCard title={t("attachments.title")}>
            <ul className="space-y-2">
              {preview.uploadedDocuments.map((doc) => (
                <DocumentItem key={doc.id} fileName={doc.file_name} />
              ))}
            </ul>
          </DocumentCard>
        )}
      </CheckAndDownloadButton>
    </section>
  );
}
