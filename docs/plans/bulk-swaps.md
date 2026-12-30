# Plan: bulk swaps

**Goal.** A "Swaps" step in the deck wizard: pick any number of cards to take
out and put in, then apply them together. Each swap is dated, may have a
description, and is kept in a history that works like git commits: nothing is
removed, and undoing a swap adds a new entry.

| Step | Scope | State |
|---|---|---|
| 1 | Schema, migration, RLS | done |
| 2 | `src/lib/deck-swap.ts`: plan, apply and invert a swap (pure) + tests | done |
| 3 | Swap routes: create, list, edit description/date, revert | done |
| 4 | Version delete rules | done |
| 5 | Swaps page, step 4 in `deck-steps.tsx`, version labels | done |
| 6 | "Already in Deck X" warning | done |
| 7 | "Swap commander" (clones the deck) | done |
| 8 | Soft-deleted decks: delete button, "Deleted decks" list, restore | done |
| 9 | Apply `20261230120000_add_deck_swaps` to the hosted project | not started — must happen before this code runs against it |

## Decided with the user

- Applying a swap creates a new version. The version it started from is unchanged.
- One "Apply" does everything; there are no saved drafts.
- Outs and ins are two plain lists, not pairs. The counts may differ; the page
  warns when the result isn't 100 cards.
- Cards swapped out go to Potential. Basic lands only drop in count.
- Cards come in from Potential, Wishlist, Library or card search. All sources
  show only Commander-legal cards inside the commander's colour identity.
- Library quantities never change. A card already in another deck gets a
  warning, which doesn't block the swap.
- The date defaults to today and can be changed.
- Deleting a swap means reverting it, as in git, and is itself recorded.
- Versions created by swaps are named with a UUID.
- Builder edits stay as they are and are not recorded as swaps.
- The commander can't be swapped here. "Swap commander" clones the deck.
- Not in this release: before/after preview, suggested replacements.

## Confirmed details

1. **Versions without swaps can still be deleted.** A version that a swap
   started from or created can't be, because the history points at it. On a
   swap's version, "Delete" becomes "Revert".
2. **Deleting a deck only hides it.** `Deck.deletedAt` is set; versions, games and
   swaps stay, and "Deleted decks" on `/decks` restores it. Every Prisma read of
   a user's decks filters `deletedAt: null`; the "Own decks" policy does the same
   for GraphQL and the Data API, which also lost `DELETE` on `Deck`. Deleting
   the account still removes everything.
3. **A revert puts cards back where they came from**: Potential, Wishlist, or
   out of the version if they came from the library or search.
4. **UUIDs are shortened on screen** to 8 characters, like a git hash, next to
   the date and description. The version can still be renamed.
5. **"Swap commander" clones the version being viewed**, not every version. The
   old commander and any cards outside the new colour identity go to Potential.

## Schema

`DeckSwap`
- `id`: UUID, also used as the new version's name
- `deckId`: cascades with the deck
- `fromVersionId`, `toVersionId` (unique)
- `description?`, `swappedAt`
- `revertsSwapId?`: set when this swap is a revert
- `createdAt`, `updatedAt`

`DeckSwapCard`
- `swapId` (cascade), `cardId`, `quantity`
- `direction`: `OUT` or `IN`
- `source`: `MAIN`, `POTENTIAL`, `WISHLIST`, `LIBRARY` or `SEARCH`
- `toSlot?`: where it went; null means it left the version
- unique on `(swapId, cardId)`, so a card can't be both out and in

The card list is stored, not derived by comparing versions, because later
builder edits would change the comparison.

**Foreign keys to `DeckVersion` use `NO ACTION`, not `RESTRICT` or `CASCADE`.**
The database then refuses to delete a version the history needs. `NO ACTION` is
checked at the end of the statement, so deleting the deck, which removes both
sides (an account deletion, now that decks are soft-deleted), still works.

**RLS:** owner-only `SELECT` through `Deck`, and grant only `SELECT` to
`authenticated`. All writes go through Prisma, so the browser can't rewrite the
history. Migrations are hand-written and applied with `prisma migrate deploy`
(see `deck-versions.md`).

## Applying a swap

`POST /api/decks/[id]/versions/[versionId]/swaps` with
`{ out: [{ cardId, quantity }], in: [{ cardId, quantity, source }], description?, swappedAt? }`

Behind `requireVersionAccess`, in one transaction:

1. Lock the deck row, as version delete does.
2. Re-read the version's cards and validate against them. Out cards must be in
   the main deck and not the commander. In cards must be legal, inside the
   colour identity, and not already in the main deck unless basic. Library cards
   must belong to the caller. The page may be stale, so a mismatch answers 409
   and names the cards.
3. Copy the version, change the copy, record the swap, and make the copy current.

Quantities above 1 are for basics only. Use `isBasicLand`; the card route's own
"basic land" text check misses snow basics. A basic has one row per version, so
one sitting in Potential moves to the main deck whole.

With no commander set there is no colour identity to filter by, so the page
sends the user to step 1.

Other routes:
- `GET /api/decks/[id]/swaps`: the deck's swaps, newest first
- `PATCH /api/decks/[id]/swaps/[swapId]`: description and date only
- `POST /api/decks/[id]/swaps/[swapId]/revert` with `{ versionId, dryRun? }`
- `POST /api/decks/[id]/restore`: bring back a deleted deck

There is no `DELETE` route.

## Reverting

A revert applies the opposite of the swap to the version being viewed and
creates another version. Later swaps are kept. A revert can itself be reverted.

A swap can only be reverted where it is in effect: `swapStateIn` walks the
version's ancestry and answers applied, reverted or absent. Without it,
reverting twice added the basics twice, since a land count can't show that the
swap was already undone. To keep that ancestry whole, deleting a hand-made
version hands its children to its parent.

Cards may have moved since. A card already where the revert would put it, or no
longer where the swap left it, is skipped. The confirmation lists what will
change and what will be skipped, and only actual changes are recorded. If
nothing would change, the answer is 409.

## Page

`/decks/[id]/swaps`, reading `?v=` like the other deck pages.

- **Out:** the main deck by card type, without the commander; count steppers on basics.
- **In:** tabs for Potential, Wishlist, Library and Search. Search reuses
  `CardQuery` with identity set to "at most" the commander's colours.
- **Bar:** out and in counts, resulting deck size, date, description, Apply.
- **History:** short id, date, description, cards out and in, links to the
  version and its comparison with the one before, and Revert.

**Library warning:** shown when the main decks of the user's *other* decks
already use as many copies as they own. Only each deck's current version counts.

## Swap commander

A button on the Swaps page opens `CommanderPicker` and asks for a deck name.
`POST /api/decks/[id]/clone` with `{ versionId, commanderId, name }` creates the
new deck in one transaction, with a single version `v1`. The original deck is
unchanged.

- **Copied:** cards, description, pile names, themes, templates, role overrides,
  annotations.
- **Not copied:** other versions, swap history, game logs.
- If the new commander is already in the deck, that row becomes the commander.
- The dialog lists the cards that would move to Potential before confirming.

## Verified

- Unit: `test/deck-swap.test.ts`, 10 tests.
- Signed in, against the local database: 66 API checks (refusals, reverts,
  simultaneous applies, clone, other accounts, Data API, delete and restore) and
  a headless Chrome run through the whole page.
- `verify:graphql` passes. Run it with nothing else using the database: it
  counts every statement, so parallel traffic fails its N+1 check.
