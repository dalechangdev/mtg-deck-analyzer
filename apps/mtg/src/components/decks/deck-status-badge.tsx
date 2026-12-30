import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { DeckOwnership, DeckStatus } from "@/lib/deck-ownership";

const STATUS_LABEL: Record<DeckStatus, string> = { physical: "Physical", theory: "Theory" };

const STATUS_STYLE: Record<DeckStatus, string> = {
  physical: "bg-success-surface-strong text-success",
  theory: "bg-muted text-muted-foreground",
};

export function DeckStatusBadge({
  ownership: { status, owned, total },
  className,
}: {
  ownership: Pick<DeckOwnership<unknown>, "status" | "owned" | "total">;
  className?: string;
}) {
  return (
    <Badge
      title={
        total === 0
          ? "No cards in the main deck yet"
          : `Your Library covers ${owned} of ${total} main-deck cards`
      }
      className={cn(STATUS_STYLE[status], className)}
    >
      {STATUS_LABEL[status]}
    </Badge>
  );
}
