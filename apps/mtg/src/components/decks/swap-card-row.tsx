"use client";

import { Button } from "@/components/ui/button";
import type { CardData } from "@/lib/commander";

interface Props {
  card: CardData;
  direction: "out" | "in";
  /** Copies picked; 0 when the card isn't part of the swap. */
  quantity: number;
  max: number;
  /** Copies per click. Below `max`, the row gets a stepper instead of one button. */
  step: number;
  note?: string;
  warning?: string | null;
  disabled?: boolean;
  onChange: (quantity: number) => void;
}

export function SwapCardRow({
  card,
  direction,
  quantity,
  max,
  step,
  note,
  warning,
  disabled,
  onChange,
}: Props) {
  const picked = quantity > 0;
  const verb = direction === "out" ? "Take out" : "Put in";

  return (
    <li
      className={`flex items-center gap-2.5 rounded-md px-2 py-1 ${picked ? "bg-primary/10" : "hover:bg-muted/50"}`}
    >
      {card.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.imageUrl} alt="" loading="lazy" className="w-8 rounded-sm" />
      ) : (
        <div className="h-11 w-8 rounded-sm bg-muted" />
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-body font-medium" title={card.oracleText ?? undefined}>
          {card.name}
        </div>
        <div className="truncate text-label text-muted-foreground">
          {card.manaCost && <span className="mr-1 font-mono">{card.manaCost}</span>}
          {card.typeLine}
          {note && ` · ${note}`}
        </div>
        {warning && <div className="text-label text-warning">{warning}</div>}
      </div>
      {step < max ? (
        <div className="flex items-center gap-1">
          <Button
            size="xs"
            variant="outline"
            disabled={quantity === 0}
            aria-label={`One fewer ${card.name}`}
            onClick={() => onChange(quantity - step)}
          >
            −
          </Button>
          <span className="w-6 text-center font-mono text-body">{quantity}</span>
          <Button
            size="xs"
            variant="outline"
            disabled={quantity >= max}
            aria-label={`${verb} one more ${card.name}`}
            onClick={() => onChange(quantity + step)}
          >
            +
          </Button>
        </div>
      ) : (
        <Button
          size="xs"
          variant={picked ? "default" : "outline"}
          disabled={disabled}
          aria-pressed={picked}
          aria-label={`${verb} ${card.name}`}
          onClick={() => onChange(picked ? 0 : max)}
        >
          {picked ? "✓ Picked" : verb}
        </Button>
      )}
    </li>
  );
}
