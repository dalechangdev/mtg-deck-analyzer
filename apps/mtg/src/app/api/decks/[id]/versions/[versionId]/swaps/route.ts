import { NextResponse } from "next/server";
import { requireVersionAccess } from "@/lib/ownership";
import { parseSwapDetails, parseSwapRequest } from "@/lib/deck-swap-input";
import { applySwap } from "@/lib/deck-swap-store";
import { readJsonBody } from "@/lib/template-input";

type Ctx = { params: Promise<{ id: string; versionId: string }> };

/**
 * POST { out, in, description?, swappedAt? } — swap cards in bulk.
 *
 * Creates a new version from this one and makes it current. 409 when the cards
 * no longer fit the version as it is now, which is how a stale page finds out.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id: deckId, versionId } = await params;
  const access = await requireVersionAccess(deckId, versionId);
  if (access.response) return access.response;

  const body = await readJsonBody(req);
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });
  const request = parseSwapRequest(body.value);
  if (!request.ok) return NextResponse.json({ error: request.error }, { status: request.status });
  const details = parseSwapDetails(body.value);
  if (!details.ok) return NextResponse.json({ error: details.error }, { status: details.status });

  const result = await applySwap(access.userId, deckId, versionId, request.value, details.value);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ id: result.swapId, versionId: result.versionId }, { status: 201 });
}
