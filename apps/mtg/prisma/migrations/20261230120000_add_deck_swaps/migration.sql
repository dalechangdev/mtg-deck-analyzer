-- Bulk swaps and soft-deleted decks (docs/plans/bulk-swaps.md).
-- Hand-written for the same reason as 20260913130000_add_card_produced_mana:
-- `migrate dev` can't replay the RLS migration into a shadow database.

ALTER TABLE "Deck" ADD COLUMN "deletedAt" TIMESTAMP(3);

CREATE TYPE "SwapDirection" AS ENUM ('OUT', 'IN');
CREATE TYPE "SwapSource" AS ENUM ('MAIN', 'POTENTIAL', 'WISHLIST', 'LIBRARY', 'SEARCH');

CREATE TABLE "DeckSwap" (
    "id" TEXT NOT NULL,
    "deckId" TEXT NOT NULL,
    "fromVersionId" TEXT NOT NULL,
    "toVersionId" TEXT NOT NULL,
    "description" TEXT,
    "swappedAt" TIMESTAMP(3) NOT NULL,
    "revertsSwapId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeckSwap_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DeckSwapCard" (
    "swapId" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "direction" "SwapDirection" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "source" "SwapSource" NOT NULL,
    "toSlot" TEXT,

    CONSTRAINT "DeckSwapCard_pkey" PRIMARY KEY ("swapId", "cardId"),
    CONSTRAINT "DeckSwapCard_quantity_check" CHECK ("quantity" > 0)
);

CREATE UNIQUE INDEX "DeckSwap_toVersionId_key" ON "DeckSwap"("toVersionId");
CREATE INDEX "DeckSwap_deckId_createdAt_idx" ON "DeckSwap"("deckId", "createdAt");
CREATE INDEX "DeckSwap_fromVersionId_idx" ON "DeckSwap"("fromVersionId");
CREATE INDEX "DeckSwap_revertsSwapId_idx" ON "DeckSwap"("revertsSwapId");
CREATE INDEX "DeckSwapCard_cardId_idx" ON "DeckSwapCard"("cardId");

ALTER TABLE "DeckSwap"
  ADD CONSTRAINT "DeckSwap_deckId_fkey"
  FOREIGN KEY ("deckId") REFERENCES "Deck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- NO ACTION: a version the history points at can't be deleted. The check runs at
-- the end of the statement, so deleting an account, which cascades through the
-- deck to both the versions and the swaps, still works. RESTRICT would block it.
ALTER TABLE "DeckSwap"
  ADD CONSTRAINT "DeckSwap_fromVersionId_fkey"
  FOREIGN KEY ("fromVersionId") REFERENCES "DeckVersion"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "DeckSwap"
  ADD CONSTRAINT "DeckSwap_toVersionId_fkey"
  FOREIGN KEY ("toVersionId") REFERENCES "DeckVersion"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "DeckSwap"
  ADD CONSTRAINT "DeckSwap_revertsSwapId_fkey"
  FOREIGN KEY ("revertsSwapId") REFERENCES "DeckSwap"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

ALTER TABLE "DeckSwapCard"
  ADD CONSTRAINT "DeckSwapCard_swapId_fkey"
  FOREIGN KEY ("swapId") REFERENCES "DeckSwap"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeckSwapCard"
  ADD CONSTRAINT "DeckSwapCard_cardId_fkey"
  FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- History is append-only and written by the server (Prisma) alone, so the Data
-- API gets SELECT and nothing else.
ALTER TABLE "DeckSwap" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DeckSwapCard" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Swaps of own decks" ON "DeckSwap"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "Deck" d WHERE d.id = "DeckSwap"."deckId" AND d."userId" = (SELECT auth.uid())
  ));

CREATE POLICY "Cards in swaps of own decks" ON "DeckSwapCard"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "DeckSwap" s
    JOIN "Deck" d ON d.id = s."deckId"
    WHERE s.id = "DeckSwapCard"."swapId" AND d."userId" = (SELECT auth.uid())
  ));

REVOKE ALL ON "DeckSwap", "DeckSwapCard" FROM anon, authenticated;
GRANT SELECT ON "DeckSwap", "DeckSwapCard" TO authenticated;

-- A deleted deck disappears from GraphQL and the Data API. The policies on its
-- versions, cards, games and swaps read "Deck" under this policy, so they follow.
DROP POLICY "Own decks" ON "Deck";

CREATE POLICY "Own decks" ON "Deck"
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = "userId" AND "deletedAt" IS NULL)
  WITH CHECK (
    (SELECT auth.uid()) = "userId"
    AND ("currentVersionId" IS NULL OR private.is_own_version_of_deck("currentVersionId", "id"))
  );

-- Deleting a deck is now a soft delete, done by the server. Without this, a Data
-- API DELETE would still remove the row and cascade through its history.
REVOKE DELETE, TRUNCATE ON "Deck" FROM anon, authenticated;
