"use client";

import { useCallback, useMemo, useState } from "react";

export type SortDirection = "asc" | "desc";

type SortState<TColumn extends string> = {
  column: TColumn;
  direction: SortDirection;
};

type UseTableSortProps<TItem, TColumn extends string> = {
  items: TItem[];
  comparators: Record<TColumn, (left: TItem, right: TItem) => number>;
  initialColumn: TColumn;
  initialDirection?: SortDirection;
};

export const useTableSort = <TItem, TColumn extends string>({
  items,
  comparators,
  initialColumn,
  initialDirection = "asc",
}: UseTableSortProps<TItem, TColumn>) => {
  const [sort, setSort] = useState<SortState<TColumn>>({
    column: initialColumn,
    direction: initialDirection,
  });

  const handleSort = useCallback((column: TColumn) => {
    setSort((current) => {
      if (current.column !== column) {
        return {
          column,
          direction: "asc",
        };
      }

      return {
        column,
        direction: current.direction === "asc" ? "desc" : "asc",
      };
    });
  }, []);

  const sortedItems = useMemo(() => {
    const comparator = comparators[sort.column];
    const directionMultiplier = sort.direction === "asc" ? 1 : -1;

    return [...items].sort(
      (left, right) => comparator(left, right) * directionMultiplier,
    );
  }, [items, comparators, sort]);

  return {
    sortedItems,
    sortColumn: sort.column,
    sortDirection: sort.direction,
    handleSort,
  };
};