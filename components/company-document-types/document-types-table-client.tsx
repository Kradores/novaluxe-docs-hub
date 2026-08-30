"use client";

import SortableTableHeader from "@/components/sortable-table-header";
import { useTableSort } from "@/hooks/use-table-sort";

import DeleteTypeButton from "./delete-type-button";
import { DocumentType } from "./document-types-table";

type SortColumn = "name" | "createdAt";

type Props = {
  data: DocumentType[];
  isUser: boolean;
  labels: {
    name: string;
    createdAt: string;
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
  (left: DocumentType, right: DocumentType) => number
> = {
  name: (left, right) => nameCollator.compare(left.name, right.name),

  createdAt: (left, right) =>
    new Date(left.created_at).getTime() -
    new Date(right.created_at).getTime(),
};

export default function DocumentTypesTableClient({
  data,
  isUser,
  labels,
}: Props) {
  const {
    sortedItems,
    sortColumn,
    sortDirection,
    handleSort,
  } = useTableSort<DocumentType, SortColumn>({
    items: data,
    comparators,
    initialColumn: "name",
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
              active={sortColumn === "name"}
              direction={sortDirection}
              label={labels.name}
              onSort={() => handleSort("name")}
            />

            <SortableTableHeader
              active={sortColumn === "createdAt"}
              direction={sortDirection}
              label={labels.createdAt}
              onSort={() => handleSort("createdAt")}
            />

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
              <td className="px-4 py-2 font-medium">{item.name}</td>

              <td className="px-4 py-2 text-muted-foreground text-nowrap">
                {new Date(item.created_at).toLocaleDateString()}
              </td>

              {!isUser && (
                <td className="px-4 py-2 text-center">
                  <DeleteTypeButton id={item.id} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}