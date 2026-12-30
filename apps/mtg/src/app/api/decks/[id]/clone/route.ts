import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireVersionAccess } from "@/lib/ownership";
import { rowsForCommander } from "@/lib/deck-swap";
import { loadSwapFacts, loadSwapRows } from "@/lib/deck-swap-store";
import { readJsonBody } from "@/lib/template-input";

const MAX_NAME_LENGTH = 100;

/**
 * POST { versionId, commanderId, name } — "Swap commander": a new deck holding
 * one version's cards, led by a different commander. The original is untouched.
 *
 * Other versions, swap history and game logs are not copied: they are about the
 * old deck.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: deckId } = await params;
  const body = await readJsonBody(req);
  const versionId = body.ok && typeof body.value.versionId === "string" ? body.value.versionId : "";

  const access = await requireVersionAccess(deckId, versionId);
  if (access.response) return access.response;
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });

  const { commanderId } = body.value;
  const name = typeof body.value.name === "string" ? body.value.name.trim() : "";
  if (!name) return NextResponse.json({ error: "Name required" }, { status: 400 });
  if (name.length > MAX_NAME_LENGTH) {
    return NextResponse.json(
      { error: `Name must be ${MAX_NAME_LENGTH} characters or fewer` },
      { status: 400 }
    );
  }
  if (typeof commanderId !== "string") {
    return NextResponse.json({ error: "commanderId required" }, { status: 400 });
  }

  const commander = await prisma.card.findFirst({
    where: { id: commanderId, canBeCommander: true, isCommanderLegal: true },
    select: { id: true },
  });
  if (!commander) {
    return NextResponse.json({ error: "That card can't be a commander" }, { status: 400 });
  }

  const outcome = await prisma.$transaction(async (tx) => {
    const source = await tx.deck.findUniqueOrThrow({
      where: { id: deckId },
      include: {
        themes: { select: { id: true } },
        templates: { select: { templateId: true, attachedAt: true } },
        cardRoles: { select: { cardId: true, roleId: true, assignment: true } },
        annotations: { select: { cardId: true, content: true, createdAt: true } },
      },
    });
    const rows = await loadSwapRows(tx, versionId);
    if (rows.some((r) => r.isCommander && r.cardId === commanderId)) return null;

    const facts = await loadSwapFacts(tx, [commanderId, ...rows.map((r) => r.cardId)]);
    const next = rowsForCommander(rows, facts, commanderId);

    const created = await tx.deck.create({
      data: {
        userId: access.userId,
        name,
        description: source.description,
        maybeboardName: source.maybeboardName,
        wishlistName: source.wishlistName,
        themes: { connect: source.themes },
        templates: { createMany: { data: source.templates } },
        cardRoles: { createMany: { data: source.cardRoles } },
        annotations: { createMany: { data: source.annotations } },
        versions: { create: { name: "v1", cards: { createMany: { data: next.rows } } } },
      },
      include: { versions: { select: { id: true } } },
    });
    await tx.deck.update({
      where: { id: created.id },
      data: { currentVersionId: created.versions[0].id },
    });
    return { id: created.id };
  });

  if (!outcome) {
    return NextResponse.json({ error: "That card already leads this deck" }, { status: 409 });
  }
  return NextResponse.json(outcome, { status: 201 });
}
