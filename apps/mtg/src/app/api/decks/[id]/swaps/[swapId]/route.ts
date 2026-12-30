import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireDeckAccess } from "@/lib/ownership";
import { parseSwapDetails } from "@/lib/deck-swap-input";
import { readJsonBody } from "@/lib/template-input";

type Ctx = { params: Promise<{ id: string; swapId: string }> };

/**
 * PATCH { description?, swappedAt? } — the only parts of a swap that can change.
 *
 * There is deliberately no DELETE: undoing a swap is POST /revert, which adds to
 * the history instead of removing from it.
 */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id: deckId, swapId } = await params;
  const access = await requireDeckAccess(deckId);
  if (access.response) return access.response;

  const body = await readJsonBody(req);
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });
  const details = parseSwapDetails(body.value);
  if (!details.ok) return NextResponse.json({ error: details.error }, { status: details.status });
  if (Object.keys(details.value).length === 0) {
    return NextResponse.json({ error: "description or swappedAt required" }, { status: 400 });
  }

  const { count } = await prisma.deckSwap.updateMany({
    where: { id: swapId, deckId },
    data: details.value,
  });
  if (count === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new NextResponse(null, { status: 204 });
}
