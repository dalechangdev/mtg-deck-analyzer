/** Physical/Theory: whether the Library covers a deck. No database. */

import assert from "node:assert/strict";
import test from "node:test";

import { deckOwnership, type OwnableCard } from "@/lib/deck-ownership";

const card = (quantity: number, ownedQuantity?: number, slot: OwnableCard["slot"] = "main") => ({
  slot,
  quantity,
  ownedQuantity,
});

test("physical when every main-deck card is in the Library", () => {
  const result = deckOwnership([card(1, 1), card(10, 12)]);
  assert.equal(result.status, "physical");
  assert.equal(result.owned, 2);
  assert.deepEqual(result.needed, []);
});

test("theory when a card is missing from the Library", () => {
  const missing = card(1);
  const result = deckOwnership([card(1, 1), missing]);
  assert.equal(result.status, "theory");
  assert.deepEqual(result.needed, [missing]);
});

test("theory when the Library has too few copies", () => {
  assert.equal(deckOwnership([card(10, 7)]).status, "theory");
});

test("potential and wishlist cards don't count", () => {
  const result = deckOwnership([card(1, 1), card(1, 0, "maybe"), card(1, 0, "wishlist")]);
  assert.equal(result.status, "physical");
  assert.equal(result.total, 1);
});

test("a deck with no main-deck cards is a theory", () => {
  assert.equal(deckOwnership([]).status, "theory");
  assert.equal(deckOwnership([card(1, 1, "maybe")]).status, "theory");
});
