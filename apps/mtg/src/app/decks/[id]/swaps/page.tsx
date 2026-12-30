import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { SwapView, type IncomingPile } from "@/components/decks/swap-view";
import { toImageUrl } from "@/lib/card-detail";
import { isBasicLand, type CardData } from "@/lib/commander";
import { deckEntryInclude, deckEntryOrderBy, toDeckEntry } from "@/lib/deck-entry";
import { illegalReason } from "@/lib/deck-swap";
import { loadCopyUsage, loadSwapHistory } from "@/lib/deck-swap-store";
import { loadVersionSummaries, resolveVersionId } from "@/lib/deck-version-loader";

export default async function DeckSwapsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const { v } = await searchParams;
  const userId = await requireUserId();

  const deck = await prisma.deck.findFirst({
    where: { id, userId, deletedAt: null },
    select: { name: true },
  });
  if (!deck) notFound();

  // Only after the ownership check above: these trust their deckId.
  const versionId = await resolveVersionId(id, typeof v === "string" ? v : null);
  if (!versionId) notFound();

  const [cards, library, versions, history, usage] = await Promise.all([
    prisma.deckCard.findMany({
      where: { versionId },
      include: deckEntryInclude,
      orderBy: deckEntryOrderBy,
    }),
    prisma.libraryCard.findMany({
      where: { userId },
      include: deckEntryInclude,
      orderBy: { card: { name: "asc" } },
    }),
    loadVersionSummaries(id),
    loadSwapHistory(id),
    loadCopyUsage(userId, id),
  ]);

  const entries = cards.map(toDeckEntry);
  const commanders = entries.filter((e) => e.isCommander);
  const identity =
    commanders.length > 0 ? [...new Set(commanders.flatMap((e) => e.colorIdentity))] : null;

  /** Keeps what this deck may run, and says how many were left out. */
  function pile(items: { card: CardData; quantity: number; legal: boolean }[]): IncomingPile {
    const allowed = items.filter(
      ({ card, legal }) =>
        illegalReason({ isCommanderLegal: legal, colorIdentity: card.colorIdentity }, identity) === null
    );
    return {
      cards: allowed.map(({ card, quantity }) => ({ card, quantity })),
      hidden: items.length - allowed.length,
    };
  }

  const fromSlot = (slot: "maybe" | "wishlist") =>
    pile(
      cards
        .map((dc, i) => ({ card: entries[i], quantity: dc.quantity, legal: dc.card.isCommanderLegal }))
        .filter(({ card }) => card.slot === slot)
    );

  const inMain = new Set(entries.filter((e) => e.slot === "main").map((e) => e.cardId));

  return (
    <SwapView
      // Picks belong to one version; applying a swap opens the next one.
      key={versionId}
      deckId={id}
      versionId={versionId}
      deckName={deck.name}
      entries={entries}
      identity={identity}
      potential={fromSlot("maybe")}
      wishlist={fromSlot("wishlist")}
      library={pile(
        library
          .filter((lc) => !inMain.has(lc.cardId) || isBasicLand(lc.card.typeLine))
          .map((lc) => ({
            card: {
              cardId: lc.card.id,
              name: lc.card.name,
              manaCost: lc.card.manaCost,
              cmc: lc.card.cmc,
              typeLine: lc.card.typeLine,
              oracleText: lc.card.oracleText,
              colorIdentity: lc.card.colorIdentity,
              keywords: lc.card.keywords,
              canBeCommander: lc.card.canBeCommander,
              imageUrl: toImageUrl(lc.card.printings, lc.card.faces),
            },
            quantity: 1,
            legal: lc.card.isCommanderLegal,
          }))
      )}
      usage={usage}
      versions={versions}
      history={history}
    />
  );
}
