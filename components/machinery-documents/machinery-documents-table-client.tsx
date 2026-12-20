"use client";

import { useMemo } from "react";
import { useLocale } from "next-intl";

import SortableTableHeader from "@/components/sortable-table-header";
import DocumentStatusBadge from "@/components/document-status-badge";
import { useTableSort } from "@/hooks/use-table-sort";
import { compareExpirationDates } from "@/lib/machinery-documents";
import type { MachineryDocument } from "@/types/machinery";

import DownloadButton from "./download-button";
import DeleteConfirmButton from "./delete-confirm-button";

type SortColumn = "documentType" | "fileName" | "createdAt" | "expirationDate";

type Props = {
  data: MachineryDocument[];
  machineId: string;
  canManage: boolean;
  today: string;
  labels: {
    documentType: string;
    fileName: string;
    createdAt: string;
    expirationDate: string;
    expirationStatus: string;
    actions: string;
    noResults: string;
    sortByDocumentType: string;
    sortByFileName: string;
    sortByCreatedAt: string;
    sortByExpirationDate: string;
  };
};

export default function MachineryDocumentsTableClient({
  data,
  machineId,
  canManage,
  today,
  labels,
}: Props) {
  const locale = useLocale();
  const comparators = useMemo<
    Record<SortColumn, (left: MachineryDocument, right: MachineryDocument) => number>
  >(() => {
    const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
    return {
      documentType: (left, right) => collator.compare(left.machinery_document_types.name, right.machinery_document_types.name),
      fileName: (left, right) => collator.compare(left.file_name, right.file_name),
      createdAt: (left, right) => new Date(left.created_at).getTime() - new Date(right.created_at).getTime(),
      expirationDate: (left, right) => compareExpirationDates(left.expiration_date, right.expiration_date),
    };
  }, [locale]);

  const { sortedItems, sortColumn, sortDirection, handleSort } = useTableSort<
    MachineryDocument,
    SortColumn
  >({
    items: data,
    comparators,
    initialColumn: "documentType",
  });

  if (!data.length) {
    return <p className="text-sm text-muted-foreground">{labels.noResults}</p>;
  }

  const formatDate = (value: string) =>
    new Date(value).toLocaleDateString(locale, { timeZone: "UTC" });

  const headers = [
    { column: "documentType", label: labels.documentType, ariaLabel: labels.sortByDocumentType },
    { column: "fileName", label: labels.fileName, ariaLabel: labels.sortByFileName },
    { column: "createdAt", label: labels.createdAt, ariaLabel: labels.sortByCreatedAt },
    { column: "expirationDate", label: labels.expirationDate, ariaLabel: labels.sortByExpirationDate },
  ] as const;

  return (
    <div className="w-full min-w-0 max-w-full overflow-x-auto rounded-md border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted">
          <tr>
            {headers.map(({ column, label, ariaLabel }) => (
              <SortableTableHeader
                key={column}
                active={sortColumn === column}
                ariaLabel={ariaLabel}
                direction={sortDirection}
                label={label}
                onSort={() => handleSort(column)}
              />
            ))}
            <th className="px-4 py-2 text-left" scope="col">{labels.expirationStatus}</th>
            <th className="px-4 py-2" scope="col">{labels.actions}</th>
          </tr>
        </thead>
        <tbody>
          {sortedItems.map((item) => (
            <tr key={item.id} className="border-t">
              <td className="px-4 py-2 font-medium min-w-36 max-w-64 wrap-anywhere">
                {item.machinery_document_types.name}
              </td>
              <td className="px-4 py-2 font-medium min-w-40 max-w-80">
                <span className="block max-w-64 truncate" title={item.file_name}>{item.file_name}</span>
              </td>
              <td className="px-4 py-2 text-muted-foreground text-nowrap">
                {formatDate(item.created_at)}
              </td>
              <td className="px-4 py-2 text-muted-foreground text-nowrap">
                {item.expiration_date ? formatDate(item.expiration_date) : "—"}
              </td>
              <td className="px-4 py-2 text-nowrap">
                <DocumentStatusBadge expirationDate={item.expiration_date} referenceDate={today} />
              </td>
              <td className="px-4 py-2 text-nowrap">
                <div className="flex items-center justify-center gap-1">
                  <DownloadButton documentId={item.id} fileName={item.file_name} machineId={machineId} />
                  {canManage && (
                    <DeleteConfirmButton fileName={item.file_name} id={item.id} machineId={machineId} />
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
