import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { toImageUrl } from "@/lib/card-detail";
import { TRIVIA_TAG_ROOTS } from "@/lib/oracle-tags";
import { fetchLowestEurCents } from "@/lib/scryfall";
import {
  ALTERNATIVES_PAGE_SIZE,
  MIN_MATCH,
  weighTags,
  type AlternativesResponse,
  type SourceTag,
} from "@/lib/card-alternatives";

/**
 * Commander-legal cards that share the given card's Scryfall tags, best match
 * first. Reads no user data. Null when the card doesn't exist.
 */
export async function findAlternatives(
  cardId: string,
  commanderIds: string[],
  page: number
): Promise<AlternativesResponse | null> {
  const [card, commanders, totalCards, sourceTags] = await Promise.all([
    prisma.card.findUnique({ where: { id: cardId }, select: { colorIdentity: true } }),
    prisma.card.findMany({ where: { id: { in: commanderIds } }, select: { id: true, colorIdentity: true } }),
    prisma.card.count(),
    prisma.$queryRaw<SourceTag[]>`
      SELECT t.id, t.slug, t.label, t.description, t."parentIds",
             (SELECT count(*)::int FROM "CardOracleTag" x WHERE x."tagId" = t.id) AS "cardCount"
      FROM "CardOracleTag" s JOIN "OracleTag" t ON t.id = s."tagId"
      WHERE s."cardId" = ${cardId}
    `,
  ]);
  if (!card) return null;

  const colorIdentity =
    commanders.length > 0 ? [...new Set(commanders.flatMap((c) => c.colorIdentity))] : card.colorIdentity;
  // Only another commander can stand in for a commander.
  const replacesCommander = commanders.some((c) => c.id === cardId);

  const tags = weighTags(sourceTags, totalCards, TRIVIA_TAG_ROOTS);
  const used = tags.filter((t) => t.weight > 0);
  const ranked =
    used.length > 0 ? await rank(cardId, used, colorIdentity, replacesCommander) : [];
  const pageRows = ranked.slice((page - 1) * ALTERNATIVES_PAGE_SIZE, page * ALTERNATIVES_PAGE_SIZE);
  const ids = pageRows.map((r) => r.id);

  const [cards, shared, prices] = await Promise.all([
    prisma.card.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        name: true,
        typeLine: true,
        printings: { take: 1, orderBy: { setCode: "desc" }, select: { imageUris: true, scryfallUri: true } },
        faces: { orderBy: { faceIndex: "asc" }, select: { imageUri: true } },
      },
    }),
    prisma.cardOracleTag.findMany({
      where: { cardId: { in: ids }, tagId: { in: used.map((t) => t.id) } },
      select: { cardId: true, tagId: true },
    }),
    // Prices are a nicety here; Scryfall being down shouldn't hide the matches.
    fetchLowestEurCents(ids).catch(() => new Map<string, number>()),
  ]);
  const cardById = new Map(cards.map((c) => [c.id, c]));
  const sharedKeys = new Set(shared.map((s) => `${s.cardId}|${s.tagId}`));

  return {
    tags: tags.map((t) => ({
      slug: t.slug,
      label: t.label,
      description: t.description,
      usedForMatching: t.weight > 0,
    })),
    colorIdentity,
    alternatives: pageRows.flatMap(({ id, match }) => {
      const c = cardById.get(id);
      if (!c) return [];
      return {
        id,
        name: c.name,
        typeLine: c.typeLine,
        imageUrl: toImageUrl(c.printings, c.faces),
        scryfallUri: c.printings[0]?.scryfallUri ?? null,
        match,
        sharedTags: used.filter((t) => sharedKeys.has(`${id}|${t.id}`)).map((t) => t.label),
        priceCents: prices.get(id) ?? null,
      };
    }),
    page,
    pageSize: ALTERNATIVES_PAGE_SIZE,
    total: ranked.length,
  };
}

/**
 * Every qualifying card, best first. Equal matches put the card with fewer tags
 * first: it does the shared job and less besides. Returned whole (at most a
 * couple of thousand ids) so the total stays right on any page.
 */
function rank(
  cardId: string,
  tags: { id: string; weight: number }[],
  colorIdentity: string[],
  commandersOnly: boolean
): Promise<{ id: string; match: number }[]> {
  const totalWeight = tags.reduce((sum, t) => sum + t.weight, 0);
  return prisma.$queryRaw<{ id: string; match: number }[]>`
    WITH source AS (
      SELECT * FROM unnest(${tags.map((t) => t.id)}::text[], ${tags.map((t) => t.weight)}::float8[])
        AS s("tagId", weight)
    ),
    scored AS MATERIALIZED (
      SELECT m."cardId", sum(s.weight) / ${totalWeight}::float8 AS match
      FROM "CardOracleTag" m JOIN source s USING ("tagId")
      WHERE m."cardId" <> ${cardId}
      GROUP BY m."cardId"
      HAVING sum(s.weight) >= ${MIN_MATCH * totalWeight}::float8
    )
    SELECT c.id, scored.match
    FROM scored JOIN "Card" c ON c.id = scored."cardId"
    WHERE c."isCommanderLegal"
      AND c."colorIdentity" <@ ${colorIdentity}::text[]
      ${commandersOnly ? Prisma.sql`AND c."canBeCommander"` : Prisma.empty}
    -- Rounded so float summation order can't split a tie.
    ORDER BY round(scored.match::numeric, 6) DESC,
             (SELECT count(*) FROM "CardOracleTag" x WHERE x."cardId" = c.id),
             c.name, c.id
  `;
}
