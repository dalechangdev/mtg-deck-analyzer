import assert from "node:assert/strict";
import test from "node:test";

import { isActive, isForeground, subscribeToActivity, trackFetch } from "../src/lib/request-activity";

const ORIGIN = "http://localhost:3000";
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test("ignores prefetches, other origins and dev tooling", () => {
  assert.equal(isForeground("/api/cards", undefined, ORIGIN), true);
  assert.equal(isForeground(new URL("/decks", ORIGIN), { headers: { rsc: "1" } }, ORIGIN), true);
  assert.equal(isForeground("/decks", { headers: { "next-router-prefetch": "1" } }, ORIGIN), false);
  assert.equal(
    isForeground(
      new Request(`${ORIGIN}/decks`, { headers: { "next-router-segment-prefetch": "/_tree" } }),
      undefined,
      ORIGIN,
    ),
    false,
  );
  assert.equal(isForeground("https://example.com/x", undefined, ORIGIN), false);
  assert.equal(isForeground("/__nextjs_font/x", undefined, ORIGIN), false);
});

test("stays active until a streamed body ends, and leaves it readable", async () => {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
  const tracked = trackFetch(async () => new Response(body), ORIGIN);

  const response = await tracked("/api/prices/decklist");
  await settle();
  assert.equal(isActive(), true);

  controller.enqueue(new TextEncoder().encode("done"));
  controller.close();
  assert.equal(await response.text(), "done");
  await settle();
  assert.equal(isActive(), false);
});

test("overlapping requests notify once on start and once on finish", async () => {
  const seen: boolean[] = [];
  const unsubscribe = subscribeToActivity(() => seen.push(isActive()));
  const tracked = trackFetch(async () => {
    await settle();
    return new Response("ok");
  }, ORIGIN);

  await Promise.all([tracked("/a"), tracked("/b")]);
  await settle();
  unsubscribe();
  assert.deepEqual(seen, [true, false]);
});

test("a failed request or a bodiless response does not leave the bar running", async () => {
  const failing = trackFetch(async () => {
    throw new TypeError("offline");
  }, ORIGIN);
  await assert.rejects(failing("/api/cards"), /offline/);
  assert.equal(isActive(), false);

  await trackFetch(async () => new Response(null, { status: 204 }), ORIGIN)("/api/cart/1");
  await settle();
  assert.equal(isActive(), false);
});
