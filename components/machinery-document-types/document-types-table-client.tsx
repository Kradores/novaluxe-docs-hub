"use client";

import { useMemo } from "react";
import { useLocale } from "next-intl";

import SortableTableHeader from "@/components/sortable-table-header";
import { useTableSort } from "@/hooks/use-table-sort";
import type { MachineryDocumentType } from "@/types/machinery";

import DeleteTypeButton from "./delete-type-button";

type SortColumn = "name" | "createdAt";

type Props = {
  data: MachineryDocumentType[];
  canManage: boolean;
  labels: {
    name: string;
    createdAt: string;
    actions: string;
    noResults: string;
    sortByName: string;
    sortByCreatedAt: string;
  };
};

export default function DocumentTypesTableClient({
  data,
  canManage,
  labels,
}: Props) {
  const locale = useLocale();
  const comparators = useMemo<
    Record<
      SortColumn,
      (left: MachineryDocumentType, right: MachineryDocumentType) => number
    >
  >(() => {
    const nameCollator = new Intl.Collator(locale, {
      numeric: true,
      sensitivity: "base",
    });

    return {
      name: (left, right) => nameCollator.compare(left.name, right.name),
      createdAt: (left, right) =>
        new Date(left.created_at).getTime() - new Date(right.created_at).getTime(),
    };
  }, [locale]);

  const { sortedItems, sortColumn, sortDirection, handleSort } = useTableSort<
    MachineryDocumentType,
    SortColumn
  >({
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
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted">
          <tr>
            <SortableTableHeader
              active={sortColumn === "name"}
              ariaLabel={labels.sortByName}
              direction={sortDirection}
              label={labels.name}
              onSort={() => handleSort("name")}
            />

            <SortableTableHeader
              active={sortColumn === "createdAt"}
              ariaLabel={labels.sortByCreatedAt}
              direction={sortDirection}
              label={labels.createdAt}
              onSort={() => handleSort("createdAt")}
            />

            {canManage && (
              <th className="px-4 py-2" scope="col">
                {labels.actions}
              </th>
            )}
          </tr>
        </thead>

        <tbody>
          {sortedItems.map((item) => (
            <tr key={item.id} className="border-t">
              <td className="px-4 py-2 font-medium wrap-anywhere">{item.name}</td>
              <td className="px-4 py-2 text-muted-foreground text-nowrap">
                {new Date(item.created_at).toLocaleDateString(locale, {
                  timeZone: "UTC",
                })}
              </td>

              {canManage && (
                <td className="px-4 py-2 text-center">
                  <DeleteTypeButton id={item.id} name={item.name} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
