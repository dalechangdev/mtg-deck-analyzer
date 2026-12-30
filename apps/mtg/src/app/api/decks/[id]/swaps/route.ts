import { NextResponse } from "next/server";
import { requireDeckAccess } from "@/lib/ownership";
import { loadSwapHistory } from "@/lib/deck-swap-store";

/** GET — the deck's swap history, newest first. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await requireDeckAccess(id);
  if (access.response) return access.response;

  return NextResponse.json({ swaps: await loadSwapHistory(id) });
}
