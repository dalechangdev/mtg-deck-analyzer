import { NextResponse } from "next/server";
import { requireUserIdOr401 } from "@/lib/auth";
import { findAlternatives } from "@/lib/card-alternatives-query";

type Ctx = { params: Promise<{ id: string }> };

/** A list has one commander, or two with partner; anything past this is a mistake. */
const MAX_COMMANDERS = 4;

/**
 * Cards sharing this card's Scryfall tags, for the alternatives modal on
 * /prices. `commanders` (comma-separated card ids) sets the colour identity.
 * Reads no user data, but signed-in only like the rest of /prices, since each
 * page costs a Scryfall request.
 */
export async function GET(req: Request, { params }: Ctx) {
  const auth = await requireUserIdOr401();
  if (auth.response) return auth.response;

  const { id } = await params;
  const query = new URL(req.url).searchParams;
  const page = Number(query.get("page") ?? 1);
  if (!Number.isSafeInteger(page) || page < 1) {
    return NextResponse.json({ error: "Invalid page" }, { status: 400 });
  }
  const commanders = (query.get("commanders") ?? "").split(",").filter(Boolean).slice(0, MAX_COMMANDERS);

  const result = await findAlternatives(id, commanders, page);
  if (!result) return NextResponse.json({ error: "Card not found" }, { status: 404 });
  return NextResponse.json(result);
}
