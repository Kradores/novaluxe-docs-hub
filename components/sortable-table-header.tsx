"use client";

import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { SortDirection } from "@/hooks/use-table-sort";

type Props = {
  active: boolean;
  direction: SortDirection;
  label: string;
  ariaLabel?: string;
  className?: string;
  onSort: () => void;
};

export default function SortableTableHeader({
  active,
  direction,
  label,
  ariaLabel,
  className,
  onSort,
}: Props) {
  const Icon = !active
    ? ChevronsUpDown
    : direction === "asc"
      ? ArrowUp
      : ArrowDown;

  return (
    <th
      aria-sort={
        active
          ? direction === "asc"
            ? "ascending"
            : "descending"
          : "none"
      }
      className={cn("px-4 py-2 text-left", className)}
      scope="col"
    >
      <Button
        aria-label={ariaLabel ?? `Sort by ${label}`}
        className="-ml-3 h-8 px-3"
        type="button"
        variant="ghost"
        onClick={onSort}
      >
        {label}
        <Icon className="size-4" />
      </Button>
    </th>
  );
}