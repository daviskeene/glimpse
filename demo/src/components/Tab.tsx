import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** One option in a row of mutually exclusive choices; the parent owns the `role="tablist"`. */
export default function Tab({
  active,
  onSelect,
  children,
}: {
  active: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onSelect}
      className={cn(
        "shrink-0 rounded-md px-2.5 py-1 text-[13px] transition-colors",
        active ? "bg-sunken font-medium text-fg" : "text-fg-2 hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}
