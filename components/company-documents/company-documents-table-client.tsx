"use client";

import SortableTableHeader from "@/components/sortable-table-header";
import { useTableSort } from "@/hooks/use-table-sort";
import { CompanyDocumentModel } from "@/types/company-documents";
import DownloadButton from "./download-button";
import DeleteConfirmButton from "./delete-confirm-button";
import DocumentStatusBadge from "../document-status-badge";


type SortColumn = "companyDocumentType" | "fileName" | "createdAt" | "expirationDate";

type Props = {
  data: CompanyDocumentModel[];
  isUser: boolean;
  labels: {
    companyDocumentType: string;
    fileName: string;
    createdAt: string;
    expirationDate: string;
    expirationStatus: string;
    actions: string;
    noResults: string;
  };
};

const nameCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

const comparators: Record<
  SortColumn,
  (left: CompanyDocumentModel, right: CompanyDocumentModel) => number
> = {
  companyDocumentType: (left, right) => nameCollator.compare(left.company_document_types.name, right.company_document_types.name),
  fileName: (left, right) => nameCollator.compare(left.file_name, right.file_name),

  createdAt: (left, right) =>
    new Date(left.created_at).getTime() -
    new Date(right.created_at).getTime(),

  expirationDate: (left, right) => {
    if (left.expiration_date === null && right.expiration_date === null) return 0;
    if (left.expiration_date === null) return -1;
    if (right.expiration_date === null) return 1;
    return new Date(left.created_at).getTime() -
    new Date(right.created_at).getTime();
  },
};

export default function CompanyDocumentsTableClient({
  data,
  isUser,
  labels,
}: Props) {
  const {
    sortedItems,
    sortColumn,
    sortDirection,
    handleSort,
  } = useTableSort<CompanyDocumentModel, SortColumn>({
    items: data,
    comparators,
    initialColumn: "companyDocumentType",
  });

  if (!data.length) {
    return (
      <p className="text-sm text-muted-foreground">{labels.noResults}</p>
    );
  }

  return (
    <div className="rounded-md border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted">
          <tr>
            <SortableTableHeader
              active={sortColumn === "companyDocumentType"}
              direction={sortDirection}
              label={labels.companyDocumentType}
              onSort={() => handleSort("companyDocumentType")}
            />

            <SortableTableHeader
              active={sortColumn === "fileName"}
              direction={sortDirection}
              label={labels.fileName}
              onSort={() => handleSort("fileName")}
            />

            <SortableTableHeader
              active={sortColumn === "createdAt"}
              direction={sortDirection}
              label={labels.createdAt}
              onSort={() => handleSort("createdAt")}
            />

            <SortableTableHeader
              active={sortColumn === "expirationDate"}
              direction={sortDirection}
              label={labels.expirationDate}
              onSort={() => handleSort("expirationDate")}
            />

            <th className="px-4 py-2" scope="col">
              {labels.expirationStatus}
            </th>

            {!isUser && (
              <th className="px-4 py-2" scope="col">
                {labels.actions}
              </th>
            )}
          </tr>
        </thead>

        <tbody>
          {sortedItems.map((item) => (
            <tr key={item.id} className="border-t">
              <td className="px-4 py-2 font-medium">
                {item.company_document_types.name}
              </td>
              <td className="px-4 py-2 font-medium overflow-hidden text-ellipsis text-nowrap max-w-0 w-full">
                {item.file_name}
              </td>
              <td className="px-4 py-2 text-muted-foreground text-nowrap">
                {new Date(item.created_at).toLocaleDateString()}
              </td>
              <td className="px-4 py-2 text-muted-foreground text-nowrap">
                {item.expiration_date
                  ? new Date(item.expiration_date).toLocaleDateString()
                  : "-"}
              </td>
              <td className="px-4 py-2 text-muted-foreground text-nowrap">
                <DocumentStatusBadge expirationDate={item.expiration_date} />
              </td>
              <td className="px-4 py-2 text-center text-nowrap">
                <DownloadButton filePath={item.file_path} />
                {!isUser && (
                  <DeleteConfirmButton filePath={item.file_path} id={item.id} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}