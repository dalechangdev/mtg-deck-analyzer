import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PageShell } from "@/components/ui/shell";
import { DeleteDeckButton, RestoreDeckButton } from "@/components/decks/deck-delete-buttons";
import { DeckStatusBadge } from "@/components/decks/deck-status-badge";
import { deckOwnership, type OwnableCard } from "@/lib/deck-ownership";

export const dynamic = "force-dynamic";

export default async function DecksPage() {
  const userId = await requireUserId();

  const decks = await prisma.deck.findMany({
    where: { userId, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    include: {
      // Commander and card count describe the version the deck opens on.
      currentVersion: {
        include: {
          cards: {
            where: { isCommander: true },
            include: {
              card: {
                include: {
                  printings: { take: 1, orderBy: { setCode: "desc" } },
                  faces: { take: 1, orderBy: { faceIndex: "asc" } },
                },
              },
            },
            take: 1,
          },
          _count: { select: { cards: true } },
        },
      },
    },
  });

  // Every main-deck card of those versions with the viewer's Library count, for
  // the Physical/Theory badge. Scoped by ids from the user-filtered query above.
  const mainCards = await prisma.deckCard.findMany({
    where: {
      versionId: { in: decks.flatMap((d) => d.currentVersionId ?? []) },
      slot: "main",
    },
    select: {
      versionId: true,
      quantity: true,
      card: {
        select: { libraryEntries: { where: { userId }, take: 1, select: { quantity: true } } },
      },
    },
  });
  const cardsByVersion = new Map<string, OwnableCard[]>();
  for (const row of mainCards) {
    const cards = cardsByVersion.get(row.versionId) ?? [];
    cards.push({
      slot: "main",
      quantity: row.quantity,
      ownedQuantity: row.card.libraryEntries[0]?.quantity,
    });
    cardsByVersion.set(row.versionId, cards);
  }

  const deleted = await prisma.deck.findMany({
    where: { userId, deletedAt: { not: null } },
    orderBy: { deletedAt: "desc" },
    select: { id: true, name: true, deletedAt: true },
  });

  return (
    <PageShell className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-title font-semibold">Decks</h1>
        <div className="flex items-center gap-2">
          <Link href="/decks/new" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
            Blank Deck
          </Link>
          <Link href="/decks/start" className={cn(buttonVariants({ size: "sm" }))}>
            Build from Template
          </Link>
        </div>
      </div>

      {decks.length === 0 ? (
        <p className="text-muted-foreground text-ui">
          No decks yet.{" "}
          <Link href="/decks/new" className="underline hover:text-foreground">
            Create your first deck.
          </Link>
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {decks.map((deck) => {
            const commanderCard = deck.currentVersion?.cards[0]?.card;
            const cardCount = deck.currentVersion?._count.cards ?? 0;
            const ownership = deckOwnership(cardsByVersion.get(deck.currentVersionId ?? "") ?? []);
            const printing = commanderCard?.printings[0];
            const imageUris = printing?.imageUris as Record<string, string> | null;
            const imageUrl =
              imageUris?.art_crop ?? imageUris?.normal ?? commanderCard?.faces[0]?.imageUri ?? null;

            return (
              // The delete button sits beside the link, not inside it: a button in
              // an anchor is invalid and would navigate.
              <div key={deck.id} className="group relative">
                <Link
                  href={`/decks/${deck.id}`}
                  className="block rounded-xl border border-border bg-card overflow-hidden hover:border-primary/50 transition-colors"
                >
                  <div className="h-28 bg-muted overflow-hidden">
                    {imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={imageUrl}
                        alt={commanderCard?.name ?? ""}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-muted-foreground text-body">
                        No Commander
                      </div>
                    )}
                  </div>
                  <div className="p-3 space-y-0.5">
                    <div className="font-medium text-ui truncate">{deck.name}</div>
                    {commanderCard && (
                      <div className="text-body text-muted-foreground truncate">{commanderCard.name}</div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-body text-muted-foreground">{cardCount} / 100 cards</span>
                      <DeckStatusBadge ownership={ownership} />
                    </div>
                  </div>
                </Link>
                <DeleteDeckButton id={deck.id} name={deck.name} />
              </div>
            );
          })}
        </div>
      )}

      {deleted.length > 0 && (
        <details className="text-body">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
            Deleted decks ({deleted.length})
          </summary>
          <ul className="mt-2 max-w-md divide-y divide-border rounded-xl border border-border">
            {deleted.map((deck) => (
              <li key={deck.id} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 truncate">{deck.name}</span>
                <span className="text-label text-muted-foreground">
                  {deck.deletedAt?.toISOString().slice(0, 10)}
                </span>
                <RestoreDeckButton id={deck.id} name={deck.name} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </PageShell>
  );
}
