import type { SwapMove } from "@/lib/deck-swap";

// Client-safe URL builders and shapes for deck pages and the deck API. No server imports.

/** One row of a deck's version list, as the versions API and pages hand it to clients. */
export type VersionSummary = {
  id: string;
  name: string;
  notes: string | null;
  parentVersionId: string | null;
  isCurrent: boolean;
  /** Main-slot card quantity, commander included — the number checked against 100. */
  mainCount: number;
  /** Games with no recorded result count toward `games` but none of the three. */
  record: { games: number; wins: number; losses: number; draws: number };
  /** The swap that created this version, if one did. */
  swap: { id: string; description: string | null; swappedAt: string } | null;
  /** A swap started from or created this version, so it can't be deleted. */
  inSwapHistory: boolean;
  createdAt: string;
  updatedAt: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Swaps name their version with a UUID; show it like a short git hash. */
export function shortVersionName(name: string): string {
  return UUID.test(name) ? name.slice(0, 8) : name;
}

/** Short name plus the swap's date and description, for lists of versions. */
export function versionLabel(version: Pick<VersionSummary, "name" | "swap">): string {
  const short = shortVersionName(version.name);
  // A renamed version already says what it is.
  if (!version.swap || short === version.name) return short;
  return [short, version.swap.swappedAt, version.swap.description].filter(Boolean).join(" · ");
}

/** A version's card list, or one card in it when `deckCardId` is given. */
export function versionCardsUrl(deckId: string, versionId: string, deckCardId?: string): string {
  const base = `/api/decks/${deckId}/versions/${versionId}/cards`;
  return deckCardId ? `${base}/${deckCardId}` : base;
}

/** Cards that could fill one of the template's requirements — the template builder's list. */
export function candidatesUrl(
  deckId: string,
  versionId: string,
  params: { roleId: string; q?: string; owned?: boolean; offset?: number; limit?: number }
): string {
  const search = new URLSearchParams({ roleId: params.roleId });
  if (params.q?.trim()) search.set("q", params.q.trim());
  if (params.owned) search.set("owned", "1");
  if (params.offset) search.set("offset", String(params.offset));
  if (params.limit) search.set("limit", String(params.limit));
  return `/api/decks/${deckId}/versions/${versionId}/candidates?${search}`;
}

/** The deck's version collection, or one version when `versionId` is given. */
export function versionsApiUrl(deckId: string, versionId?: string): string {
  const base = `/api/decks/${deckId}/versions`;
  return versionId ? `${base}/${versionId}` : base;
}

/**
 * A deck page pinned to a version: `/decks/[id][subpath]?…&v=[versionId]`.
 *
 * Every in-app link between deck pages goes through this, so moving from the
 * builder to analysis and back stays on the version you were looking at rather
 * than snapping back to the current one.
 */
export function deckPageUrl(
  deckId: string,
  versionId: string,
  subpath: "" | "/build" | "/builder" | "/builder/sacrifice" | "/analysis" | "/versions" | "/swaps" = "",
  params: Record<string, string> = {}
): string {
  const search = new URLSearchParams({ ...params, v: versionId });
  return `/decks/${deckId}${subpath}?${search}`;
}

/** One swap in a deck's history, as the swaps API and page hand it to clients. */
export type SwapEntry = {
  id: string;
  fromVersion: { id: string; name: string };
  toVersion: { id: string; name: string };
  description: string | null;
  /** Calendar date, `YYYY-MM-DD`. */
  swappedAt: string;
  /** Set when this swap undid an earlier one. */
  revertsSwapId: string | null;
  /** Swaps that undid this one. */
  revertedByIds: string[];
  cards: (SwapMove & { name: string })[];
};

/** What a revert would do, from the revert endpoint's dry run. */
export type RevertPreview = {
  cards: (SwapMove & { name: string })[];
  skipped: { cardId: string; name: string; reason: string }[];
};

/** Apply a swap on top of a version. */
export function versionSwapsUrl(deckId: string, versionId: string): string {
  return `/api/decks/${deckId}/versions/${versionId}/swaps`;
}

/** The deck's swap history, or one swap in it. */
export function swapsApiUrl(deckId: string, swapId?: string): string {
  const base = `/api/decks/${deckId}/swaps`;
  return swapId ? `${base}/${swapId}` : base;
}

export type GameResult = "WIN" | "LOSS" | "DRAW";

/** One logged game, as the games API and page hand it to clients. */
export type GameLogEntry = {
  id: string;
  /** Calendar date, `YYYY-MM-DD`. */
  playedAt: string;
  /** Null for a game that wasn't finished or wasn't tracked. */
  result: GameResult | null;
  podSize: number | null;
  opponents: string | null;
  turns: number | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

/** A version's game log, or one game in it when `gameId` is given. */
export function gamesApiUrl(deckId: string, versionId: string, gameId?: string): string {
  const base = `/api/decks/${deckId}/versions/${versionId}/games`;
  return gameId ? `${base}/${gameId}` : base;
}

/** The game log page for a version. The version is in the path, not `?v=`: the page is about that version. */
export function gamesPageUrl(deckId: string, versionId: string): string {
  return `/decks/${deckId}/versions/${versionId}/games`;
}

/**
 * The compare page: version `a` against baseline `b`. Omit `b` to compare with
 * a's parent (or, failing that, the newest other version); omit `templateId` to
 * score against the deck's attached template.
 */
export function compareUrl(deckId: string, a: string, b?: string, templateId?: string): string {
  const search = new URLSearchParams({ a });
  if (b) search.set("b", b);
  if (templateId) search.set("templateId", templateId);
  return `/decks/${deckId}/compare?${search}`;
}
