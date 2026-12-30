import "server-only";

import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { DeckSlot } from "@/lib/commander";
import type { RevertPreview, SwapEntry } from "@/lib/deck-api";
import {
  applyMoves,
  planRevert,
  planSwap,
  swapStateIn,
  type SwapCardFacts,
  type SwapMove,
  type SwapRequest,
  type SwapRow,
} from "@/lib/deck-swap";
import type { SwapDetails } from "@/lib/deck-swap-input";

/**
 * PRECONDITION FOR EVERY FUNCTION IN THIS FILE: the caller has already passed
 * requireDeckAccess or requireVersionAccess for these ids.
 */

const NOTHING_TO_REVERT =
  "Nothing to revert: none of this swap's cards are still where it left them";

const NOT_IN_EFFECT = {
  reverted: "This swap is already reverted in this version",
  absent: "This version doesn't include that swap",
};

type Failure = { ok: false; error: string; status: 404 | 409 };
export type CommitResult = { ok: true; swapId: string; versionId: string } | Failure;

/** Today as the calendar-day convention stores it (see parseCalendarDate). */
function today(): Date {
  return new Date(`${new Date().toISOString().slice(0, 10)}T12:00:00.000Z`);
}

export async function loadSwapRows(
  db: Prisma.TransactionClient,
  versionId: string
): Promise<SwapRow[]> {
  const rows = await db.deckCard.findMany({
    where: { versionId },
    select: { cardId: true, quantity: true, slot: true, isCommander: true },
  });
  return rows.map((r) => ({ ...r, slot: r.slot as DeckSlot }));
}

export async function loadSwapFacts(
  db: Prisma.TransactionClient,
  cardIds: string[]
): Promise<Map<string, SwapCardFacts>> {
  const cards = await db.card.findMany({
    where: { id: { in: [...new Set(cardIds)] } },
    select: { id: true, name: true, typeLine: true, colorIdentity: true, isCommanderLegal: true },
  });
  return new Map(cards.map(({ id, ...card }) => [id, { cardId: id, ...card }]));
}

/**
 * Record a swap: a new version holding the resulting cards, the swap row, and
 * "current" moved to the new version. The version it reads from is not touched.
 */
async function commit(
  tx: Prisma.TransactionClient,
  deckId: string,
  fromVersionId: string,
  rows: SwapRow[],
  moves: SwapMove[],
  details: SwapDetails & { revertsSwapId?: string }
): Promise<CommitResult> {
  // One UUID for both, so the version's short name is also the swap's.
  const id = randomUUID();
  const version = await tx.deckVersion.create({
    data: {
      deckId,
      name: id,
      parentVersionId: fromVersionId,
      cards: { createMany: { data: applyMoves(rows, moves) } },
    },
    select: { id: true },
  });
  await tx.deckSwap.create({
    data: {
      id,
      deckId,
      fromVersionId,
      toVersionId: version.id,
      description: details.description ?? null,
      swappedAt: details.swappedAt ?? today(),
      revertsSwapId: details.revertsSwapId ?? null,
      cards: { createMany: { data: moves } },
    },
  });
  await tx.deck.update({ where: { id: deckId }, data: { currentVersionId: version.id } });
  return { ok: true, swapId: id, versionId: version.id };
}

/** Serialises with version deletes and other swaps on this deck. False when it's gone. */
async function lockVersion(
  tx: Prisma.TransactionClient,
  deckId: string,
  versionId: string
): Promise<boolean> {
  await tx.$queryRaw`SELECT id FROM "Deck" WHERE id = ${deckId} FOR UPDATE`;
  return (
    (await tx.deckVersion.count({
      where: { id: versionId, deckId, deck: { deletedAt: null } },
    })) === 1
  );
}

export async function applySwap(
  userId: string,
  deckId: string,
  versionId: string,
  request: SwapRequest,
  details: SwapDetails
): Promise<CommitResult> {
  return prisma.$transaction(async (tx) => {
    if (!(await lockVersion(tx, deckId, versionId))) {
      return { ok: false, error: "Not found", status: 404 };
    }

    const rows = await loadSwapRows(tx, versionId);
    const facts = await loadSwapFacts(tx, [
      ...rows.map((r) => r.cardId),
      ...request.out.map((c) => c.cardId),
      ...request.in.map((c) => c.cardId),
    ]);

    // "From the library" is only recorded for cards the caller really owns.
    const claimed = request.in.filter((c) => c.source === "LIBRARY").map((c) => c.cardId);
    const owned = new Set(
      claimed.length === 0
        ? []
        : (
            await tx.libraryCard.findMany({
              where: { userId, cardId: { in: claimed } },
              select: { cardId: true },
            })
          ).map((c) => c.cardId)
    );
    const incoming = request.in.map((c) =>
      c.source === "LIBRARY" && !owned.has(c.cardId) ? { ...c, source: "SEARCH" as const } : c
    );

    const plan = planSwap(rows, facts, { out: request.out, in: incoming });
    if (!plan.ok) return { ok: false, error: plan.error, status: 409 };
    return commit(tx, deckId, versionId, rows, plan.moves, details);
  });
}

async function planRevertOf(
  tx: Prisma.TransactionClient,
  deckId: string,
  versionId: string,
  swapId: string
) {
  const swap = await tx.deckSwap.findFirst({
    where: { id: swapId, deckId },
    select: { id: true, description: true, cards: true },
  });
  if (!swap) return { ok: false, error: "Not found", status: 404 } satisfies Failure;

  const lineage = await tx.deckVersion.findMany({
    where: { deckId },
    select: {
      id: true,
      parentVersionId: true,
      createdBy: { select: { id: true, revertsSwapId: true } },
    },
  });
  const state = swapStateIn(lineage, versionId, swapId);
  if (state !== "applied") {
    return { ok: false, error: NOT_IN_EFFECT[state], status: 409 } satisfies Failure;
  }

  const rows = await loadSwapRows(tx, versionId);
  const facts = await loadSwapFacts(tx, [...rows, ...swap.cards].map((c) => c.cardId));
  const original = swap.cards.map((c) => ({ ...c, toSlot: c.toSlot as DeckSlot | null }));
  return { ok: true as const, swap, rows, facts, ...planRevert(rows, facts, original) };
}

/** What reverting `swapId` on top of `versionId` would do. */
export async function previewRevert(
  deckId: string,
  versionId: string,
  swapId: string
): Promise<{ ok: true; preview: RevertPreview } | Failure> {
  const plan = await planRevertOf(prisma, deckId, versionId, swapId);
  if (!plan.ok) return plan;
  const name = (cardId: string) => plan.facts.get(cardId)?.name ?? "Unknown card";
  return {
    ok: true,
    preview: {
      cards: plan.moves.map((m) => ({ ...m, name: name(m.cardId) })),
      skipped: plan.skipped.map((s) => ({ ...s, name: name(s.cardId) })),
    },
  };
}

export async function revertSwap(
  deckId: string,
  versionId: string,
  swapId: string,
  details: SwapDetails
): Promise<CommitResult> {
  return prisma.$transaction(async (tx) => {
    if (!(await lockVersion(tx, deckId, versionId))) {
      return { ok: false, error: "Not found", status: 404 };
    }
    const plan = await planRevertOf(tx, deckId, versionId, swapId);
    if (!plan.ok) return plan;
    if (plan.moves.length === 0) return { ok: false, error: NOTHING_TO_REVERT, status: 409 };

    return commit(tx, deckId, versionId, plan.rows, plan.moves, {
      ...details,
      description:
        details.description ?? `Revert "${plan.swap.description ?? plan.swap.id.slice(0, 8)}"`,
      revertsSwapId: swapId,
    });
  });
}

/** Every swap in the deck, newest first. */
export async function loadSwapHistory(deckId: string): Promise<SwapEntry[]> {
  const swaps = await prisma.deckSwap.findMany({
    where: { deckId },
    orderBy: { createdAt: "desc" },
    include: {
      fromVersion: { select: { id: true, name: true } },
      toVersion: { select: { id: true, name: true } },
      revertedBy: { select: { id: true }, orderBy: { createdAt: "asc" } },
      cards: { include: { card: { select: { name: true } } }, orderBy: { card: { name: "asc" } } },
    },
  });

  return swaps.map((s) => ({
    id: s.id,
    fromVersion: s.fromVersion,
    toVersion: s.toVersion,
    description: s.description,
    swappedAt: s.swappedAt.toISOString().slice(0, 10),
    revertsSwapId: s.revertsSwapId,
    revertedByIds: s.revertedBy.map((r) => r.id),
    cards: s.cards.map((c) => ({
      cardId: c.cardId,
      name: c.card.name,
      direction: c.direction,
      quantity: c.quantity,
      source: c.source,
      toSlot: c.toSlot as DeckSlot | null,
    })),
  }));
}

export type CopyUsage = Record<string, { owned: number; used: number; decks: string[] }>;

/**
 * Owned cards that the user's other decks already run: copies owned, copies in
 * use, and where. Counts the main deck of each deck's current version only, so
 * several versions of one deck don't look like several copies.
 */
export async function loadCopyUsage(userId: string, exceptDeckId: string): Promise<CopyUsage> {
  const [library, inDecks] = await Promise.all([
    prisma.libraryCard.findMany({ where: { userId }, select: { cardId: true, quantity: true } }),
    prisma.deckCard.findMany({
      where: {
        slot: "main",
        version: { currentOf: { is: { userId, deletedAt: null, id: { not: exceptDeckId } } } },
        card: { libraryEntries: { some: { userId } } },
      },
      select: {
        cardId: true,
        quantity: true,
        version: { select: { deck: { select: { name: true } } } },
      },
    }),
  ]);

  const owned = new Map(library.map((c) => [c.cardId, c.quantity]));
  const usage: CopyUsage = {};
  for (const row of inDecks) {
    const entry = (usage[row.cardId] ??= { owned: owned.get(row.cardId) ?? 0, used: 0, decks: [] });
    entry.used += row.quantity;
    entry.decks.push(row.version.deck.name);
  }
  return usage;
}
