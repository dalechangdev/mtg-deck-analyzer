"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal, ModalBody, ModalHeader } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CommanderPicker } from "./commander-picker";
import type { CardData, DeckEntry } from "@/lib/commander";
import { rowsForCommander } from "@/lib/deck-swap";

interface Props {
  deckId: string;
  versionId: string;
  deckName: string;
  entries: DeckEntry[];
  onClose: () => void;
}

/** Copies this version into a new deck led by another commander. */
export function SwapCommanderModal({ deckId, versionId, deckName, entries, onClose }: Props) {
  const router = useRouter();
  const [commander, setCommander] = useState<CardData | null>(null);
  // Null until typed in, so the suggestion can follow the chosen commander.
  const [typedName, setTypedName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const name =
    typedName ?? (commander ? `${deckName} (${commander.name})`.slice(0, 100) : `${deckName} copy`);
  const same = entries.some((e) => e.isCommander && e.cardId === commander?.cardId);

  // The same rule the server applies, so the list matches what will happen.
  const moving = useMemo(() => {
    if (!commander) return [];
    const facts = new Map(
      [...entries, commander].map((c) => [c.cardId, { ...c, isCommanderLegal: true }])
    );
    const { movedToPotential } = rowsForCommander(entries, facts, commander.cardId);
    return movedToPotential.map((id) => facts.get(id)?.name ?? id);
  }, [commander, entries]);

  async function create() {
    if (!commander) return;
    setSaving(true);
    setError(null);
    const res = await fetch(`/api/decks/${deckId}/clone`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ versionId, commanderId: commander.cardId, name }),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (!res?.ok) {
      setError(body?.error ?? "Could not create the deck.");
      setSaving(false);
      return;
    }
    router.push(`/decks/${body.id}`);
  }

  return (
    <Modal open onClose={onClose} size="sm">
      <ModalHeader
        title="Swap commander"
        description="Makes a new deck from this version. This deck stays as it is."
      />
      <ModalBody className="p-5 space-y-4">
        <div className="space-y-1.5">
          <p className="text-ui font-medium">New commander</p>
          <CommanderPicker value={commander} onChange={setCommander} autoFocus />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="clone-name">Deck name</Label>
          <Input
            id="clone-name"
            value={name}
            maxLength={100}
            onChange={(e) => setTypedName(e.target.value)}
          />
        </div>
        {same && <p className="text-body text-warning">That card already leads this deck.</p>}
        {!same && moving.length > 0 && (
          <div className="text-body">
            <p className="font-medium">
              {moving.length} card{moving.length === 1 ? "" : "s"} will move to Potential
            </p>
            <p className="text-label text-muted-foreground">
              The old commander, and cards outside the new colour identity.
            </p>
            <ul className="mt-1 max-h-40 overflow-y-auto text-muted-foreground">
              {moving.map((card) => (
                <li key={card}>{card}</li>
              ))}
            </ul>
          </div>
        )}
        {error && <p role="alert" className="text-body text-danger">{error}</p>}
      </ModalBody>
      <div className="flex justify-end gap-2 px-5 py-3 border-t border-border flex-shrink-0">
        <Button variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button size="sm" onClick={create} disabled={saving || !commander || same || !name.trim()}>
          {saving ? "Creating…" : "Create deck"}
        </Button>
      </div>
    </Modal>
  );
}
