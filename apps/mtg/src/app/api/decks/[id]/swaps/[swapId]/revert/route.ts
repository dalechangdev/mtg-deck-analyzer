import { NextResponse } from "next/server";
import { requireVersionAccess } from "@/lib/ownership";
import { parseSwapDetails } from "@/lib/deck-swap-input";
import { previewRevert, revertSwap } from "@/lib/deck-swap-store";
import { readJsonBody } from "@/lib/template-input";

type Ctx = { params: Promise<{ id: string; swapId: string }> };

/**
 * POST { versionId, dryRun?, description?, swappedAt? } — undo a swap on top of
 * a version, as a new swap. `dryRun` answers with what would change and what
 * would be skipped, and writes nothing.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id: deckId, swapId } = await params;
  const body = await readJsonBody(req);
  const versionId = body.ok ? body.value.versionId : undefined;

  const access = await requireVersionAccess(deckId, typeof versionId === "string" ? versionId : "");
  if (access.response) return access.response;
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });

  if (body.value.dryRun === true) {
    const result = await previewRevert(deckId, versionId as string, swapId);
    return result.ok
      ? NextResponse.json(result.preview)
      : NextResponse.json({ error: result.error }, { status: result.status });
  }

  const details = parseSwapDetails(body.value);
  if (!details.ok) return NextResponse.json({ error: details.error }, { status: details.status });

  const result = await revertSwap(deckId, versionId as string, swapId, details.value);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ id: result.swapId, versionId: result.versionId }, { status: 201 });
}
