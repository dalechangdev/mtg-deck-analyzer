import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserIdOr401 } from "@/lib/auth";

/**
 * POST — bring back a deleted deck. Not behind requireDeckAccess, which answers
 * 404 for deleted decks; the owner check is in the where clause instead.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireUserIdOr401();
  if (auth.response) return auth.response;

  const { count } = await prisma.deck.updateMany({
    where: { id, userId: auth.userId, deletedAt: { not: null } },
    data: { deletedAt: null },
  });
  if (count === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new NextResponse(null, { status: 204 });
}
