import type { SwapRequest, SwapSource } from "@/lib/deck-swap";
import { parseCalendarDate } from "@/lib/game-log-input";
import type { ValidationFailure, ValidationResult } from "@/lib/template-input";

// Request validation for the swap endpoints: shapes only. Whether the cards fit
// the deck is planSwap's job, inside the transaction.

export const MAX_SWAP_DESCRIPTION_LENGTH = 2000;
const MAX_CARDS = 250;
const MAX_QUANTITY = 99;
const IN_SOURCES: readonly SwapSource[] = ["POTENTIAL", "WISHLIST", "LIBRARY", "SEARCH"];

export type SwapDetails = { description?: string | null; swappedAt?: Date };

function fail(error: string): ValidationFailure {
  return { ok: false, error, status: 400 };
}

function parseItems(
  raw: unknown,
  field: string
): ValidationResult<{ cardId: string; quantity: number; source: unknown }[]> {
  if (raw === undefined) return { ok: true, value: [] };
  if (!Array.isArray(raw)) return fail(`${field} must be a list`);
  if (raw.length > MAX_CARDS) return fail(`${field} can hold at most ${MAX_CARDS} cards`);

  const items = [];
  for (const entry of raw) {
    const { cardId, quantity = 1, source } = (entry ?? {}) as Record<string, unknown>;
    if (typeof cardId !== "string" || !cardId) return fail(`${field}: cardId required`);
    if (
      typeof quantity !== "number" ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_QUANTITY
    ) {
      return fail(`${field}: quantity must be a whole number from 1 to ${MAX_QUANTITY}`);
    }
    items.push({ cardId, quantity, source });
  }
  return { ok: true, value: items };
}

/** Validates only the keys present, so an update leaves the others alone. */
export function parseSwapDetails(body: Record<string, unknown>): ValidationResult<SwapDetails> {
  const details: SwapDetails = {};

  if ("description" in body) {
    const raw = body.description;
    if (raw !== null && typeof raw !== "string") return fail("description must be a string");
    if (raw && raw.length > MAX_SWAP_DESCRIPTION_LENGTH) {
      return fail(`Description must be ${MAX_SWAP_DESCRIPTION_LENGTH} characters or fewer`);
    }
    details.description = raw?.trim() || null;
  }

  if ("swappedAt" in body) {
    const date = parseCalendarDate(body.swappedAt, "swappedAt");
    if (!date.ok) return date;
    details.swappedAt = date.value;
  }

  return { ok: true, value: details };
}

export function parseSwapRequest(body: Record<string, unknown>): ValidationResult<SwapRequest> {
  const out = parseItems(body.out, "out");
  if (!out.ok) return out;
  const incoming = parseItems(body.in, "in");
  if (!incoming.ok) return incoming;

  const checked: SwapRequest["in"] = [];
  for (const item of incoming.value) {
    if (!IN_SOURCES.includes(item.source as SwapSource)) {
      return fail(`in: source must be one of ${IN_SOURCES.join(", ")}`);
    }
    checked.push({ ...item, source: item.source as SwapSource });
  }

  return {
    ok: true,
    value: { out: out.value.map(({ cardId, quantity }) => ({ cardId, quantity })), in: checked },
  };
}
