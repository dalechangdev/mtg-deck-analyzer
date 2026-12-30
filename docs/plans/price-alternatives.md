# Plan: Alternatives on /prices

**Goal.** Every priced row gets an "Alternatives" button. It opens a modal with
the card's Scryfall tags and a paginated list of cards that share them, best
match first, so an expensive card can be swapped for a cheaper one.

| Step | Scope | State |
|---|---|---|
| 1 | `src/lib/card-alternatives.ts`: tag weighting (pure) | done — `test/card-alternatives.test.ts` |
| 2 | `src/lib/card-alternatives-query.ts` and `GET /api/cards/[id]/alternatives?page=&commanders=` | done |
| 3 | `fetchLowestEurCents` in `src/lib/scryfall.ts` | done |
| 4 | Column and modal: `src/components/prices/alternatives.tsx` | done — live and saved searches share `PriceTable` |
| 5 | Browser check | partly — table and modal checked in headless Chrome on a scratch page with live data; not yet checked signed in on `/prices` |
| 6 | Original card beside the alternatives, two columns | done — each column scrolls; stacked below `md` |

## Design

**Original on the left, alternatives on the right.** The left column shows the
replaced card with its Ítaca price and its Cardmarket price. The second is there
because the alternatives only have Cardmarket prices, so it is the like-for-like
comparison.

**Rarity-weighted tag overlap.** A tag weighs `ln(cards / cards with the tag)`;
a match is the share of the source card's total weight the other card carries.
A plain count of shared tags is swamped by "triggered ability" (15,000 cards).
Below 25% (`MIN_MATCH`) a card is not listed. Ties go to the card with fewer
tags. Price does not affect the order: we store no corpus-wide price to sort by.

**Trivia tags are shown but not matched** (dashed in the modal), using the same
`TRIVIA_TAG_ROOTS` as the tag graph. A card's ancestor tags are stored on the
card, so this is found from its own tags; expanding the roots across all of
`OracleTag` took about 3s of a 4s query.

**Colour identity** is the list's commanders', or the replaced card's own if the
list names none. A commander's alternatives are limited to possible commanders.

**Prices are Scryfall's Cardmarket prices**, cheapest printing, one request per
page of 12, cached a day. Ítaca would take 5s or more per card. If Scryfall
fails, the cards still show, without prices.
