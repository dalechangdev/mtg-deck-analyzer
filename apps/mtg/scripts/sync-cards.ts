import "dotenv/config";
import { Readable } from "stream";
import { createGunzip } from "zlib";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { chain } = require("stream-chain");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { parser } = require("stream-json/jsonl/parser.js");
import { prisma } from "../src/lib/prisma";
import { fetchBulkDataUrl, canBeCommander, type ScryfallCard } from "../src/lib/scryfall";

const CHUNK = 1000;

function cardRow(card: ScryfallCard) {
  return {
    id: card.oracle_id,
    name: card.name ?? "",
    manaCost: card.mana_cost ?? null,
    cmc: card.cmc ?? 0,
    typeLine: card.type_line ?? "",
    oracleText: card.oracle_text ?? null,
    colors: card.colors ?? [],
    colorIdentity: card.color_identity ?? [],
    keywords: card.keywords ?? [],
    producedMana: card.produced_mana ?? [],
    layout: card.layout ?? null,
    power: card.power ?? null,
    toughness: card.toughness ?? null,
    loyalty: card.loyalty ?? null,
    isCommanderLegal: card.legalities?.commander === "legal",
    canBeCommander: canBeCommander(card),
  };
}

function printingRow(card: ScryfallCard) {
  return {
    id: card.id,
    cardId: card.oracle_id,
    setCode: card.set ?? "",
    setName: card.set_name ?? "",
    rarity: card.rarity ?? "",
    collectorNumber: card.collector_number ?? "",
    imageUris: card.image_uris as Record<string, string> | undefined,
    scryfallUri: card.scryfall_uri,
  };
}

function faceRows(card: ScryfallCard) {
  return (card.card_faces ?? []).map((face, idx) => ({
    cardId: card.oracle_id,
    faceIndex: idx,
    name: face.name ?? "",
    manaCost: face.mana_cost ?? null,
    typeLine: face.type_line ?? "",
    oracleText: face.oracle_text ?? null,
    power: face.power ?? null,
    toughness: face.toughness ?? null,
    loyalty: face.loyalty ?? null,
    imageUri: face.image_uris?.normal ?? null,
  }));
}

/**
 * One statement per chunk: an upsert per card costs several round trips each,
 * which against the hosted database overran the transaction timeout. Printings
 * and faces are only written for new cards, so a card keeps the one printing it
 * was first synced with.
 */
async function writeChunk(cards: ScryfallCard[], known: Set<string>) {
  const added = cards.filter((c) => !known.has(c.oracle_id));
  const existing = cards.filter((c) => known.has(c.oracle_id));

  await prisma.$transaction(
    async (tx) => {
      if (existing.length > 0) {
        await tx.$executeRaw`
          UPDATE "Card" c SET
            "name" = r."name",
            "manaCost" = r."manaCost",
            "cmc" = r."cmc",
            "typeLine" = r."typeLine",
            "oracleText" = r."oracleText",
            "colors" = r."colors",
            "colorIdentity" = r."colorIdentity",
            "keywords" = r."keywords",
            "producedMana" = r."producedMana",
            "layout" = r."layout",
            "power" = r."power",
            "toughness" = r."toughness",
            "loyalty" = r."loyalty",
            "isCommanderLegal" = r."isCommanderLegal",
            "canBeCommander" = r."canBeCommander"
          FROM jsonb_populate_recordset(
            NULL::"Card", ${JSON.stringify(existing.map(cardRow))}::jsonb
          ) r
          WHERE c."id" = r."id"`;
      }
      if (added.length > 0) {
        await tx.card.createMany({ data: added.map(cardRow) });
        await tx.cardPrinting.createMany({ data: added.map(printingRow), skipDuplicates: true });
        await tx.cardFace.createMany({ data: added.flatMap(faceRows) });
      }
    },
    { timeout: 120_000, maxWait: 30_000 }
  );
  return added.length;
}

async function run() {
  console.log("Fetching Scryfall bulk data URL...");
  const url = await fetchBulkDataUrl();

  console.log("Streaming bulk data...");
  const res = await fetch(url, { headers: { "User-Agent": "mtg-deck-builder/1.0" } });
  if (!res.ok) throw new Error(`Download failed: ${res.status}`);
  if (!res.body) throw new Error("No response body");

  // The bulk file is gzipped JSONL served as application/gzip with no
  // Content-Encoding, so fetch hands back the compressed bytes untouched and
  // the gunzip has to be explicit. One JSON object per line, not an array.
  const nodeStream = Readable.fromWeb(res.body as import("stream/web").ReadableStream);
  const cards = chain([nodeStream, createGunzip(), parser()]);

  // The file has a line per printing; the gameplay fields are the same on each,
  // so the first one stands for the card.
  const byOracleId = new Map<string, ScryfallCard>();
  for await (const { value: card } of cards) {
    const legality = card.legalities?.commander;
    if (legality !== "legal" && legality !== "banned") continue;
    if (!card.oracle_id || !card.name) continue;
    if (!byOracleId.has(card.oracle_id)) byOracleId.set(card.oracle_id, card);
  }
  const all = [...byOracleId.values()];

  const known = new Set(
    (await prisma.card.findMany({ select: { id: true } })).map((c) => c.id)
  );

  let added = 0;
  for (let i = 0; i < all.length; i += CHUNK) {
    added += await writeChunk(all.slice(i, i + CHUNK), known);
    process.stdout.write(`\r${Math.min(i + CHUNK, all.length)}/${all.length} cards`);
  }

  console.log(`\nDone. ${all.length} cards synced, ${added} of them new.`);
  await prisma.$disconnect();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
