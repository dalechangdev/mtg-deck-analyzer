/**
 * Which of a card's Scryfall tags count when looking for cards that could
 * replace it, and by how much. Pure, so node:test can load it; the query is in
 * card-alternatives-query.ts. See docs/plans/price-alternatives.md.
 */

/** Small enough that a page's price lookup fits one Scryfall query (1000 characters). */
export const ALTERNATIVES_PAGE_SIZE = 12;

/**
 * Lowest share of the card's tag weight an alternative must cover. Below this
 * the only thing in common is a tag like "triggered ability".
 */
export const MIN_MATCH = 0.25;

/** A tag on the card being replaced. The card's ancestor tags are rows too (see sync-oracle-tags.ts). */
export type SourceTag = {
  id: string;
  slug: string;
  label: string;
  description: string | null;
  parentIds: string[];
  /** Cards carrying the tag, ancestors rolled up. */
  cardCount: number;
};

export type WeightedTag = SourceTag & {
  /** 0 for a trivia tag, which is shown but never matched on. */
  weight: number;
};

/**
 * Weights each tag by rarity, ln(cards / cards with the tag), so sharing "cast
 * tax" (13 cards) counts for far more than sharing "triggered ability"
 * (15,000). Tags under a trivia root (card names, cycles) weigh nothing: they
 * describe the card as an object, not what it does. Rarest first, trivia last.
 */
export function weighTags(tags: SourceTag[], totalCards: number, triviaRoots: readonly string[]): WeightedTag[] {
  // Every ancestor of a tag on the card is also on the card, so walking up
  // within this list is enough to find a trivia root.
  const byId = new Map(tags.map((t) => [t.id, t]));
  const roots = new Set(triviaRoots);
  const isTrivia = (tag: SourceTag) => {
    const seen = new Set<string>();
    const stack = [tag.id];
    while (stack.length > 0) {
      const id = stack.pop()!;
      const current = byId.get(id);
      if (!current || seen.has(id)) continue;
      if (roots.has(current.slug)) return true;
      seen.add(id);
      stack.push(...current.parentIds);
    }
    return false;
  };

  return tags
    .map((t) => ({
      ...t,
      weight: isTrivia(t) || t.cardCount === 0 ? 0 : Math.max(0, Math.log(totalCards / t.cardCount)),
    }))
    .sort((a, b) => b.weight - a.weight || a.label.localeCompare(b.label));
}

/** Wire format of `GET /api/cards/[id]/alternatives`. */
export type AlternativesResponse = {
  /** The card being replaced. */
  card: ComparedCard;
  tags: { slug: string; label: string; description: string | null; usedForMatching: boolean }[];
  /** Alternatives fit inside this identity: the list's commanders', or the card's own without one. */
  colorIdentity: string[];
  alternatives: Alternative[];
  page: number;
  pageSize: number;
  total: number;
};

export type ComparedCard = {
  id: string;
  name: string;
  typeLine: string;
  imageUrl: string | null;
  scryfallUri: string | null;
  /** Cheapest Cardmarket printing per Scryfall, EUR. Null when unknown. */
  priceCents: number | null;
};

export type Alternative = ComparedCard & {
  /** 0–1: how much of the card's tag weight this one covers. */
  match: number;
  /** Labels of the tags both cards carry, rarest first. */
  sharedTags: string[];
};
