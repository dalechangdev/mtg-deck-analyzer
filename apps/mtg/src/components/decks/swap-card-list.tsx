import { SLOT_LABEL } from "@/lib/commander";
import type { SwapMove, SwapSource } from "@/lib/deck-swap";

const SOURCE_LABEL: Record<SwapSource, string | null> = {
  MAIN: null,
  POTENTIAL: "from Potential",
  WISHLIST: "from Wishlist",
  LIBRARY: "from Library",
  SEARCH: null,
};

function note(card: SwapMove): string | null {
  if (card.direction === "IN") return SOURCE_LABEL[card.source];
  return card.toSlot ? `to ${SLOT_LABEL[card.toSlot]}` : null;
}

/** A swap's cards, out beside in. The sign carries the meaning, not only the colour. */
export function SwapCardList({ cards }: { cards: (SwapMove & { name: string })[] }) {
  return (
    <div className="grid gap-x-6 gap-y-2 text-body sm:grid-cols-2">
      {(["OUT", "IN"] as const).map((direction) => {
        const list = cards.filter((c) => c.direction === direction);
        if (list.length === 0) return null;
        return (
          <ul key={direction} aria-label={direction === "OUT" ? "Cards out" : "Cards in"}>
            {list.map((card) => (
              <li key={card.cardId}>
                <span
                  aria-hidden
                  className={`mr-1.5 font-mono ${direction === "OUT" ? "text-danger" : "text-success"}`}
                >
                  {direction === "OUT" ? "−" : "+"}
                </span>
                {card.quantity > 1 && `${card.quantity} `}
                {card.name}
                {note(card) && <span className="ml-1.5 text-label text-muted-foreground">{note(card)}</span>}
              </li>
            ))}
          </ul>
        );
      })}
    </div>
  );
}
