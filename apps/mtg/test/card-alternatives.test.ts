/** Tag weighting for the /prices alternatives modal. No database. */

import assert from "node:assert/strict";
import test from "node:test";

import { weighTags, type SourceTag } from "@/lib/card-alternatives";

function tag(slug: string, cardCount: number, parentIds: string[] = []): SourceTag {
  return { id: slug, slug, label: slug, description: null, parentIds, cardCount };
}

test("rarer tags weigh more and come first", () => {
  const out = weighTags([tag("triggered-ability", 500), tag("cast-tax", 10)], 1000, []);
  assert.deepEqual(out.map((t) => t.slug), ["cast-tax", "triggered-ability"]);
  assert.ok(out[0].weight > out[1].weight && out[1].weight > 0);
});

test("trivia roots and everything under them are kept but weigh nothing", () => {
  const out = weighTags(
    [tag("cycle", 90), tag("cycle-land", 40, ["cycle"]), tag("cycle-fetch", 5, ["cycle-land"]), tag("ramp", 100)],
    1000,
    ["cycle"]
  );
  assert.equal(out.length, 4);
  assert.deepEqual(out.filter((t) => t.weight > 0).map((t) => t.slug), ["ramp"]);
});

test("a tag on every card, or a parent cycle, is handled", () => {
  const out = weighTags([tag("a", 1000, ["b"]), tag("b", 10, ["a"])], 1000, ["cycle"]);
  assert.equal(out.find((t) => t.slug === "a")!.weight, 0);
  assert.ok(out.find((t) => t.slug === "b")!.weight > 0);
});
