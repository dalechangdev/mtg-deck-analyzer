const SCRYFALL_API = "https://api.scryfall.com";
const BULK_DATA_TYPE = "default_cards";

export interface ScryfallCard {
  id: string;
  oracle_id: string;
  name: string;
  mana_cost?: string;
  cmc: number;
  type_line: string;
  oracle_text?: string;
  colors?: string[];
  color_identity: string[];
  keywords: string[];
  /** Omitted by Scryfall when the card adds no mana. */
  produced_mana?: string[];
  layout: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  legalities: Record<string, string>;
  image_uris?: ScryfallImageUris;
  card_faces?: ScryfallCardFace[];
  set: string;
  set_name: string;
  released_at?: string;
  rarity: string;
  prices?: Record<string, string | null>;
  collector_number: string;
  scryfall_uri: string;
}

export interface ScryfallCardFace {
  name: string;
  mana_cost?: string;
  type_line: string;
  oracle_text?: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  image_uris?: ScryfallImageUris;
}

export interface ScryfallImageUris {
  small: string;
  normal: string;
  large: string;
  png: string;
  art_crop: string;
  border_crop: string;
}

export interface ScryfallSet {
  id: string;
  code: string;
  name: string;
  set_type: string;
  card_count: number;
  released_at?: string;
  digital: boolean;
  icon_svg_uri?: string;
}

// Set types that come in draftable booster packs — what you can physically open.
const BOOSTER_SET_TYPES = new Set(["core", "expansion", "masters", "draft_innovation"]);

export async function fetchSets(): Promise<ScryfallSet[]> {
  const res = await fetch(`${SCRYFALL_API}/sets`, {
    headers: { "User-Agent": "mtg-deck-builder/1.0" },
    next: { revalidate: 86400 },
  });
  if (!res.ok) throw new Error(`Scryfall sets fetch failed: ${res.status}`);
  const data = await res.json();
  const sets = data.data as ScryfallSet[];
  return sets
    .filter((s) => BOOSTER_SET_TYPES.has(s.set_type) && !s.digital && s.card_count > 0)
    .sort((a, b) => (b.released_at ?? "").localeCompare(a.released_at ?? ""));
}

export type PaperPrinting = {
  setCode: string;
  setName: string;
  releasedAt: string;
};

/** Scryfall asks for 50–100ms between API requests; pricing a deck makes one per card. */
let scryfallQueue: Promise<unknown> = Promise.resolve();
function paced<T>(task: () => Promise<T>): Promise<T> {
  const run = scryfallQueue.then(task, task);
  scryfallQueue = run.then(
    () => new Promise((r) => setTimeout(r, 100)),
    () => new Promise((r) => setTimeout(r, 100))
  );
  return run;
}

/**
 * Every paper printing of a card, one per set, newest first. CardPrinting
 * can't answer this (see sync-cards.ts), and /prices needs it to try a card's
 * other sets on Ítaca. Only the first page (175 prints) — more than any card
 * would get Ítaca attempts for.
 */
export async function fetchPaperPrintings(oracleId: string): Promise<PaperPrinting[]> {
  const params = new URLSearchParams({
    q: `oracleid:${oracleId} game:paper`,
    unique: "prints",
    order: "released",
    dir: "desc",
  });
  const res = await paced(() =>
    fetch(`${SCRYFALL_API}/cards/search?${params}`, {
      headers: { "User-Agent": "mtg-deck-builder/1.0", Accept: "application/json" },
      next: { revalidate: 86400 },
    })
  );
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Scryfall printings fetch failed: ${res.status}`);
  const data = (await res.json()) as { data: ScryfallCard[] };

  const bySet = new Map<string, PaperPrinting>();
  for (const card of data.data) {
    const setCode = card.set.toLowerCase();
    if (!bySet.has(setCode)) {
      bySet.set(setCode, { setCode, setName: card.set_name, releasedAt: card.released_at ?? "" });
    }
  }
  return [...bySet.values()];
}

/**
 * Cheapest paper price of each card in EUR cents (Scryfall's copy of
 * Cardmarket), by oracle id; cards without one are left out. One request, so
 * keep it to a page of cards: Scryfall caps a query at 1000 characters, about
 * 20 ids.
 */
export async function fetchLowestEurCents(oracleIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (oracleIds.length === 0) return out;
  const params = new URLSearchParams({
    q: `(${oracleIds.map((id) => `oracleid:${id}`).join(" or ")}) game:paper prefer:eur-low`,
    unique: "cards",
  });
  const res = await paced(() =>
    fetch(`${SCRYFALL_API}/cards/search?${params}`, {
      headers: { "User-Agent": "mtg-deck-builder/1.0", Accept: "application/json" },
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(5000),
    })
  );
  if (res.status === 404) return out;
  if (!res.ok) throw new Error(`Scryfall price fetch failed: ${res.status}`);
  const data = (await res.json()) as { data: ScryfallCard[] };
  for (const card of data.data) {
    const eur = card.prices?.eur ?? card.prices?.eur_foil;
    if (eur) out.set(card.oracle_id, Math.round(Number(eur) * 100));
  }
  return out;
}

// Cards belonging to a single set, optionally filtered by a name query,
// ordered by collector number to mirror flipping through a pack.
export async function searchSetCards(
  setCode: string,
  query: string,
  page = 1
): Promise<{ data: ScryfallCard[]; hasMore: boolean }> {
  const q = `set:${setCode}` + (query.trim() ? ` ${query.trim()}` : "");
  const params = new URLSearchParams({ q, page: String(page), order: "set", unique: "prints" });
  const res = await fetch(`${SCRYFALL_API}/cards/search?${params}`, {
    headers: { "User-Agent": "mtg-deck-builder/1.0" },
    next: { revalidate: 3600 },
  });
  if (res.status === 404) return { data: [], hasMore: false };
  if (!res.ok) throw new Error(`Scryfall set search failed: ${res.status}`);
  const data = await res.json();
  return { data: data.data, hasMore: data.has_more };
}

// Authoritative lookup of specific printings by Scryfall card id (batches of 75).
export async function fetchCollection(scryfallIds: string[]): Promise<ScryfallCard[]> {
  const out: ScryfallCard[] = [];
  for (let i = 0; i < scryfallIds.length; i += 75) {
    const identifiers = scryfallIds.slice(i, i + 75).map((id) => ({ id }));
    const res = await fetch(`${SCRYFALL_API}/cards/collection`, {
      method: "POST",
      headers: { "User-Agent": "mtg-deck-builder/1.0", "Content-Type": "application/json" },
      body: JSON.stringify({ identifiers }),
    });
    if (!res.ok) throw new Error(`Scryfall collection fetch failed: ${res.status}`);
    const data = await res.json();
    out.push(...(data.data as ScryfallCard[]));
  }
  return out;
}

export async function fetchBulkDataUrl(type: string = BULK_DATA_TYPE): Promise<string> {
  const res = await fetch(`${SCRYFALL_API}/bulk-data/${type}`, {
    headers: { "User-Agent": "mtg-deck-builder/1.0" },
  });
  if (!res.ok) throw new Error(`Scryfall bulk-data fetch failed: ${res.status}`);
  const data = await res.json();
  // Scryfall retired `download_uri` (one giant JSON array) in favour of
  // `jsonl_download_uri` -- gzipped line-delimited JSON. The fallback keeps
  // working against any endpoint that still serves the old field.
  const url = (data.jsonl_download_uri ?? data.download_uri) as string | undefined;
  if (!url) throw new Error("Scryfall bulk-data response carried no download URL");
  return url;
}

export async function searchCards(query: string, page = 1): Promise<{ data: ScryfallCard[]; hasMore: boolean }> {
  const params = new URLSearchParams({ q: query, page: String(page) });
  const res = await fetch(`${SCRYFALL_API}/cards/search?${params}`, {
    headers: { "User-Agent": "mtg-deck-builder/1.0" },
  });
  if (res.status === 404) return { data: [], hasMore: false };
  if (!res.ok) throw new Error(`Scryfall search failed: ${res.status}`);
  const data = await res.json();
  return { data: data.data, hasMore: data.has_more };
}

export function canBeCommander(card: ScryfallCard): boolean {
  const type = card.type_line?.toLowerCase() ?? "";
  if (type.includes("legendary") && type.includes("creature")) return true;
  if (card.oracle_text?.toLowerCase().includes("can be your commander")) return true;
  return false;
}
