import type { DeckSlot } from "@/lib/commander";

/** The part of a deck row that ownership depends on. `DeckEntry` satisfies it. */
export interface OwnableCard {
  slot: DeckSlot;
  quantity: number;
  /** Copies in the viewer's Library; undefined means none. */
  ownedQuantity?: number;
}

/**
 * "physical": the Library holds every card of the deck. "theory": anything else.
 * Derived, never stored, so it can't disagree with the Library.
 */
export type DeckStatus = "physical" | "theory";

export interface DeckOwnership<T> {
  /** Main-deck rows, commander included. Potential and wishlist cards don't count. */
  total: number;
  owned: number;
  needed: T[];
  status: DeckStatus;
}

/**
 * Rows, not copies: 10 Forests with 7 in the Library is one needed row. Basic
 * lands count like any other card. An empty deck is a theory.
 */
export function deckOwnership<T extends OwnableCard>(cards: T[]): DeckOwnership<T> {
  const main = cards.filter((c) => c.slot === "main");
  const needed = main.filter((c) => (c.ownedQuantity ?? 0) < c.quantity);
  return {
    total: main.length,
    owned: main.length - needed.length,
    needed,
    status: main.length > 0 && needed.length === 0 ? "physical" : "theory",
  };
}
