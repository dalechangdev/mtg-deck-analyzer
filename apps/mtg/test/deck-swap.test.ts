import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyMoves,
  mainCount,
  planRevert,
  planSwap,
  rowsForCommander,
  swapStateIn,
  type SwapCardFacts,
  type SwapRequest,
  type SwapRow,
} from "../src/lib/deck-swap";

const card = (cardId: string, colorIdentity: string[] = [], over: Partial<SwapCardFacts> = {}) => ({
  cardId,
  name: cardId,
  typeLine: "Artifact",
  colorIdentity,
  isCommanderLegal: true,
  ...over,
});

const facts = new Map(
  [
    card("cmd", ["G"], { typeLine: "Legendary Creature — Elf" }),
    card("cmdR", ["R"], { typeLine: "Legendary Creature — Goblin" }),
    card("a", ["G"]),
    card("b"),
    card("pot", ["G"]),
    card("wish"),
    card("lib"),
    card("srch"),
    card("red", ["R"]),
    card("banned", [], { isCommanderLegal: false }),
    card("forest", ["G"], { typeLine: "Basic Snow Land — Forest" }),
  ].map((c) => [c.cardId, c])
);

const row = (cardId: string, slot: SwapRow["slot"] = "main", quantity = 1): SwapRow => ({
  cardId,
  slot,
  quantity,
  isCommander: cardId === "cmd",
});

const deck = [row("cmd"), row("a"), row("b"), row("forest", "main", 10), row("pot", "maybe"), row("wish", "wishlist")];

const sorted = (rows: SwapRow[]) => [...rows].sort((x, y) => x.cardId.localeCompare(y.cardId));

function plan(rows: SwapRow[], request: Partial<SwapRequest>) {
  const result = planSwap(rows, facts, { out: [], in: [], ...request });
  assert.ok(result.ok, result.ok ? "" : result.error);
  return result.moves;
}

function refused(request: Partial<SwapRequest>, pattern: RegExp, rows = deck) {
  const result = planSwap(rows, facts, { out: [], in: [], ...request });
  assert.ok(!result.ok);
  assert.match(result.error, pattern);
}

test("outs go to Potential, ins come from every source, counts may differ", () => {
  const moves = plan(deck, {
    out: [{ cardId: "a", quantity: 1 }],
    in: [
      { cardId: "pot", quantity: 1, source: "POTENTIAL" },
      { cardId: "wish", quantity: 1, source: "WISHLIST" },
      { cardId: "lib", quantity: 1, source: "LIBRARY" },
      { cardId: "srch", quantity: 1, source: "SEARCH" },
    ],
  });
  const after = applyMoves(deck, moves);
  const slot = (id: string) => after.find((r) => r.cardId === id)?.slot;
  assert.equal(slot("a"), "maybe");
  for (const id of ["pot", "wish", "lib", "srch"]) assert.equal(slot(id), "main");
  assert.equal(mainCount(after), mainCount(deck) + 3);
  assert.equal(deck.find((r) => r.cardId === "a")?.slot, "main", "input is not mutated");
});

test("the source is read from the deck, not taken from the request", () => {
  const [move] = plan(deck, { in: [{ cardId: "pot", quantity: 1, source: "LIBRARY" }] });
  assert.equal(move.source, "POTENTIAL");
});

test("basics only change count and never go to Potential", () => {
  const out = applyMoves(deck, plan(deck, { out: [{ cardId: "forest", quantity: 3 }] }));
  assert.deepEqual(out.find((r) => r.cardId === "forest"), row("forest", "main", 7));
  const all = applyMoves(deck, plan(deck, { out: [{ cardId: "forest", quantity: 10 }] }));
  assert.equal(all.find((r) => r.cardId === "forest"), undefined);
  const more = applyMoves(deck, plan(deck, { in: [{ cardId: "forest", quantity: 2, source: "SEARCH" }] }));
  assert.equal(more.find((r) => r.cardId === "forest")?.quantity, 12);
});

test("refuses swaps that no longer fit the deck", () => {
  refused({}, /at least one/);
  refused({ out: [{ cardId: "cmd", quantity: 1 }] }, /commander/);
  refused({ out: [{ cardId: "pot", quantity: 1 }] }, /not in the main deck/);
  refused({ out: [{ cardId: "forest", quantity: 11 }] }, /only 10/);
  refused({ in: [{ cardId: "a", quantity: 1, source: "SEARCH" }] }, /already in the deck/);
  refused({ in: [{ cardId: "red", quantity: 1, source: "SEARCH" }] }, /colour identity/);
  refused({ in: [{ cardId: "banned", quantity: 1, source: "SEARCH" }] }, /not legal/);
  refused({ in: [{ cardId: "srch", quantity: 2, source: "SEARCH" }] }, /one copy/);
  refused({ in: [{ cardId: "ghost", quantity: 1, source: "SEARCH" }] }, /no longer exists/);
  refused(
    { out: [{ cardId: "forest", quantity: 1 }], in: [{ cardId: "forest", quantity: 1, source: "SEARCH" }] },
    /listed twice/
  );
  refused({ out: [{ cardId: "a", quantity: 1 }] }, /Choose a commander/, [row("a")]);
});

test("a revert restores the deck, and reverting that redoes the swap", () => {
  const moves = plan(deck, {
    out: [{ cardId: "a", quantity: 1 }, { cardId: "forest", quantity: 3 }],
    in: [
      { cardId: "pot", quantity: 1, source: "POTENTIAL" },
      { cardId: "wish", quantity: 1, source: "WISHLIST" },
      { cardId: "srch", quantity: 1, source: "SEARCH" },
    ],
  });
  const swapped = applyMoves(deck, moves);
  const undo = planRevert(swapped, facts, moves);
  assert.deepEqual(undo.skipped, []);
  const reverted = applyMoves(swapped, undo.moves);
  assert.deepEqual(sorted(reverted), sorted(deck));

  const redo = planRevert(reverted, facts, undo.moves);
  assert.deepEqual(redo.skipped, []);
  assert.deepEqual(sorted(applyMoves(reverted, redo.moves)), sorted(swapped));
});

test("a basic brought in from Potential goes back there", () => {
  const rows = [row("cmd"), row("forest", "maybe", 3)];
  const moves = plan(rows, { in: [{ cardId: "forest", quantity: 1, source: "POTENTIAL" }] });
  assert.equal(moves[0].quantity, 3);
  const after = applyMoves(rows, moves);
  assert.deepEqual(applyMoves(after, planRevert(after, facts, moves).moves), rows);
});

test("a revert skips cards that moved since and keeps the rest", () => {
  const moves = plan(deck, {
    out: [{ cardId: "a", quantity: 1 }, { cardId: "b", quantity: 1 }],
    in: [{ cardId: "pot", quantity: 1, source: "POTENTIAL" }, { cardId: "srch", quantity: 1, source: "SEARCH" }],
  });
  // Since the swap: a was put back, srch was removed.
  const later = applyMoves(deck, moves)
    .filter((r) => r.cardId !== "srch")
    .map((r) => (r.cardId === "a" ? { ...r, slot: "main" as const } : r));
  const { moves: undo, skipped } = planRevert(later, facts, moves);
  assert.deepEqual(skipped.map((s) => s.cardId), ["a", "srch"]);
  assert.deepEqual(undo.map((m) => m.cardId), ["b", "pot"]);
});

test("a new commander keeps the cards it allows and parks the rest", () => {
  const { rows, movedToPotential } = rowsForCommander(deck, facts, "cmdR");
  assert.deepEqual(movedToPotential, ["cmd", "a", "forest"]);
  assert.deepEqual(rows.filter((r) => r.isCommander).map((r) => r.cardId), ["cmdR"]);
  assert.equal(rows.find((r) => r.cardId === "b")?.slot, "main");
  assert.equal(rows.find((r) => r.cardId === "wish")?.slot, "wishlist");
});

test("a commander already in the pile is promoted, not duplicated", () => {
  const { rows } = rowsForCommander([...deck, row("cmdR", "maybe")], facts, "cmdR");
  assert.equal(rows.filter((r) => r.cardId === "cmdR").length, 1);
});

test("a swap's state follows the version's ancestry", () => {
  const version = (id: string, parentVersionId: string | null, swap?: string, revertsSwapId: string | null = null) => ({
    id,
    parentVersionId,
    createdBy: swap ? { id: swap, revertsSwapId } : null,
  });
  const versions = [
    version("v1", null),
    version("v2", "v1", "s"),
    version("v3", "v2", "undo", "s"),
    version("hand", "v3"),
    version("v4", "hand", "redo", "undo"),
    version("other", "v1"),
  ];
  assert.equal(swapStateIn(versions, "v2", "s"), "applied");
  assert.equal(swapStateIn(versions, "v3", "s"), "reverted");
  assert.equal(swapStateIn(versions, "hand", "s"), "reverted");
  assert.equal(swapStateIn(versions, "v4", "s"), "applied");
  assert.equal(swapStateIn(versions, "v4", "undo"), "reverted");
  assert.equal(swapStateIn(versions, "other", "s"), "absent");
});
