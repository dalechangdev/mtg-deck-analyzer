import { isBasicLand, isColorSubset, type DeckSlot } from "@/lib/commander";

/**
 * Bulk swaps as pure data: turn a request into moves, apply moves to a card
 * list, and build the moves that undo an earlier swap. Client-safe, no database.
 *
 * A version holds at most one row per card, so a card is in exactly one slot.
 * That shapes the basics rules: some Forests can't go to Potential while others
 * stay in the deck, so swapping basics out only lowers their count.
 */

export type SwapDirection = "OUT" | "IN";
export type SwapSource = "MAIN" | "POTENTIAL" | "WISHLIST" | "LIBRARY" | "SEARCH";

/** The catalogue facts the rules read. */
export type SwapCardFacts = {
  cardId: string;
  name: string;
  typeLine: string;
  colorIdentity: string[];
  isCommanderLegal: boolean;
};

export type SwapRow = {
  cardId: string;
  quantity: number;
  slot: DeckSlot;
  isCommander: boolean;
};

export type SwapMove = {
  cardId: string;
  direction: SwapDirection;
  quantity: number;
  source: SwapSource;
  /** "main" when IN. When OUT, null means the card leaves the version. */
  toSlot: DeckSlot | null;
};

export type SwapRequest = {
  out: { cardId: string; quantity: number }[];
  in: { cardId: string; quantity: number; source: SwapSource }[];
};

export type Skipped = { cardId: string; reason: string };

const SLOT_SOURCE: Record<DeckSlot, SwapSource> = {
  main: "MAIN",
  maybe: "POTENTIAL",
  wishlist: "WISHLIST",
};

/** Where a card that came in from `source` goes back to. */
const SOURCE_SLOT: Record<SwapSource, DeckSlot | null> = {
  MAIN: "main",
  POTENTIAL: "maybe",
  WISHLIST: "wishlist",
  LIBRARY: null,
  SEARCH: null,
};

/** Combined colour identity of the commander(s), or null when none is set. */
export function commanderIdentity(
  rows: Pick<SwapRow, "cardId" | "isCommander">[],
  facts: ReadonlyMap<string, Pick<SwapCardFacts, "colorIdentity">>
): string[] | null {
  const commanders = rows.filter((r) => r.isCommander);
  if (commanders.length === 0) return null;
  return [...new Set(commanders.flatMap((r) => facts.get(r.cardId)?.colorIdentity ?? []))];
}

/** Why a card can't be in this deck, or null when it can. */
export function illegalReason(
  card: Pick<SwapCardFacts, "isCommanderLegal" | "colorIdentity">,
  identity: string[] | null
): string | null {
  if (!card.isCommanderLegal) return "not legal in Commander";
  if (identity && !isColorSubset(card.colorIdentity, identity)) {
    return "outside the commander's colour identity";
  }
  return null;
}

/**
 * Check a request against the version's cards as they are now. The page may be
 * stale, so nothing it says about where a card sits is trusted: a card found in
 * Potential is recorded as coming from Potential whichever tab it was picked on.
 */
export function planSwap(
  rows: SwapRow[],
  facts: ReadonlyMap<string, SwapCardFacts>,
  request: SwapRequest
): { ok: true; moves: SwapMove[] } | { ok: false; error: string } {
  const rowById = new Map(rows.map((r) => [r.cardId, r]));
  const identity = commanderIdentity(rows, facts);
  if (!identity) return { ok: false, error: "Choose a commander before swapping cards" };

  const problems: string[] = [];
  const moves: SwapMove[] = [];
  const seen = new Set<string>();

  /** The card's facts, or null after noting why it can't be part of this swap. */
  function take(cardId: string): SwapCardFacts | null {
    const card = facts.get(cardId);
    if (!card) {
      problems.push("a card that no longer exists");
      return null;
    }
    if (seen.has(cardId)) {
      problems.push(`${card.name} (listed twice)`);
      return null;
    }
    seen.add(cardId);
    return card;
  }

  for (const { cardId, quantity } of request.out) {
    const card = take(cardId);
    if (!card) continue;
    const row = rowById.get(cardId);
    const basic = isBasicLand(card.typeLine);

    if (row?.slot !== "main") problems.push(`${card.name} (not in the main deck)`);
    else if (row.isCommander) problems.push(`${card.name} (the commander can't be swapped)`);
    else if (basic && quantity > row.quantity) {
      problems.push(`${card.name} (only ${row.quantity} in the deck)`);
    } else {
      moves.push({
        cardId,
        direction: "OUT",
        quantity: basic ? quantity : row.quantity,
        source: "MAIN",
        toSlot: basic ? null : "maybe",
      });
    }
  }

  for (const { cardId, quantity, source } of request.in) {
    const card = take(cardId);
    if (!card) continue;
    const row = rowById.get(cardId);
    const basic = isBasicLand(card.typeLine);
    const illegal = illegalReason(card, identity);

    if (illegal) problems.push(`${card.name} (${illegal})`);
    else if (row?.slot === "main" && !basic) problems.push(`${card.name} (already in the deck)`);
    else if (!basic && !row && quantity !== 1) problems.push(`${card.name} (one copy only)`);
    // Only LIBRARY is taken from the request; the slots are read from the rows.
    else moves.push(moveIn(cardId, row, basic, quantity, source === "LIBRARY" ? source : "SEARCH"));
  }

  if (problems.length > 0) return { ok: false, error: `Can't swap: ${problems.join(", ")}` };
  if (moves.length === 0) return { ok: false, error: "Pick at least one card to swap" };
  return { ok: true, moves };
}

function moveIn(
  cardId: string,
  row: SwapRow | undefined,
  basic: boolean,
  quantity: number,
  fallback: SwapSource
): SwapMove {
  const parked = row && row.slot !== "main" ? row : null;
  return {
    cardId,
    direction: "IN",
    // A parked row moves whole: there is nowhere to leave the remainder.
    quantity: parked ? (basic ? Math.max(quantity, parked.quantity) : parked.quantity) : quantity,
    source: parked ? SLOT_SOURCE[parked.slot] : fallback,
    toSlot: "main",
  };
}

/** The card list after `moves`. Moves must come from planSwap or planRevert over the same rows. */
export function applyMoves(rows: SwapRow[], moves: SwapMove[]): SwapRow[] {
  const next = new Map(rows.map((r) => [r.cardId, { ...r }]));

  for (const move of moves) {
    const row = next.get(move.cardId);
    if (move.direction === "IN") {
      if (row?.slot === "main") row.quantity += move.quantity;
      else {
        next.set(move.cardId, {
          cardId: move.cardId,
          quantity: move.quantity,
          slot: "main",
          isCommander: false,
        });
      }
      continue;
    }

    if (!row) continue;
    if (move.quantity < row.quantity) row.quantity -= move.quantity;
    else if (move.toSlot === null) next.delete(move.cardId);
    else row.slot = move.toSlot;
  }

  return [...next.values()];
}

type LineageVersion = {
  id: string;
  parentVersionId: string | null;
  createdBy: { id: string; revertsSwapId: string | null } | null;
};

/**
 * Whether a swap is in effect in a version, judged by the version's ancestry as
 * git would. Card positions alone can't say: a count of Forests looks the same
 * before and after a revert, so reverting twice would add them twice.
 */
export function swapStateIn(
  versions: LineageVersion[],
  versionId: string,
  swapId: string
): "applied" | "reverted" | "absent" {
  const byId = new Map(versions.map((v) => [v.id, v]));
  // Newest first, so a revert is always settled before the swap it undoes.
  const undone = new Set<string>();
  for (let v = byId.get(versionId); v; v = byId.get(v.parentVersionId ?? "")) {
    const swap = v.createdBy;
    if (!swap) continue;
    const inEffect = !undone.has(swap.id);
    if (swap.id === swapId) return inEffect ? "applied" : "reverted";
    if (inEffect && swap.revertsSwapId) undone.add(swap.revertsSwapId);
  }
  return "absent";
}

/**
 * The moves that undo `original` on a card list that may have changed since,
 * like `git revert`. A card that is no longer where the swap left it is skipped
 * and reported, never forced.
 */
export function planRevert(
  rows: SwapRow[],
  facts: ReadonlyMap<string, SwapCardFacts>,
  original: SwapMove[]
): { moves: SwapMove[]; skipped: Skipped[] } {
  const rowById = new Map(rows.map((r) => [r.cardId, r]));
  const identity = commanderIdentity(rows, facts);
  const moves: SwapMove[] = [];
  const skipped: Skipped[] = [];

  for (const move of original) {
    const { cardId } = move;
    const card = facts.get(cardId);
    const row = rowById.get(cardId);
    const basic = card ? isBasicLand(card.typeLine) : false;
    const skip = (reason: string) => skipped.push({ cardId, reason });

    if (!card) {
      skip("no longer exists");
      continue;
    }

    if (move.direction === "IN") {
      if (row?.slot !== "main") skip("no longer in the main deck");
      else if (row.isCommander) skip("now the commander");
      else {
        moves.push({
          cardId,
          direction: "OUT",
          quantity: basic ? Math.min(move.quantity, row.quantity) : row.quantity,
          source: "MAIN",
          toSlot: SOURCE_SLOT[move.source],
        });
      }
      continue;
    }

    const illegal = illegalReason(card, identity);
    if (illegal) skip(illegal);
    else if (basic) moves.push(moveIn(cardId, row, true, move.quantity, "SEARCH"));
    else if (row?.slot === "main") skip("already in the main deck");
    else if ((row?.slot ?? null) !== move.toSlot) skip("no longer where the swap left it");
    else moves.push(moveIn(cardId, row, false, move.quantity, "SEARCH"));
  }

  return { moves, skipped };
}

/** Main-deck size, commander included — the number checked against 100. */
export function mainCount(rows: Pick<SwapRow, "slot" | "quantity">[]): number {
  return rows.reduce((sum, r) => (r.slot === "main" ? sum + r.quantity : sum), 0);
}

/**
 * The cards of a copy of the deck led by a different commander. The old
 * commander, and main-deck cards the new one doesn't allow, go to Potential
 * rather than being dropped. Basics move whole, like any other row.
 */
export function rowsForCommander(
  rows: SwapRow[],
  facts: ReadonlyMap<string, SwapCardFacts>,
  commanderId: string
): { rows: SwapRow[]; movedToPotential: string[] } {
  const identity = facts.get(commanderId)?.colorIdentity ?? [];
  const movedToPotential: string[] = [];

  const next = rows
    .filter((r) => r.cardId !== commanderId)
    .map((r): SwapRow => {
      const allowed = isColorSubset(facts.get(r.cardId)?.colorIdentity ?? [], identity);
      if (r.slot !== "main" || (!r.isCommander && allowed)) return { ...r, isCommander: false };
      movedToPotential.push(r.cardId);
      return { ...r, isCommander: false, slot: "maybe" };
    });

  next.unshift({ cardId: commanderId, quantity: 1, slot: "main", isCommander: true });
  return { rows: next, movedToPotential };
}
