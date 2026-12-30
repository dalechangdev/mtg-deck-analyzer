"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal, ModalBody, ModalHeader } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { SwapCardList } from "./swap-card-list";
import { deckPageUrl, swapsApiUrl, type RevertPreview } from "@/lib/deck-api";

interface Props {
  deckId: string;
  /** The version the revert is applied on top of. */
  versionId: string;
  versionName: string;
  swap: { id: string; description: string | null };
  onClose: () => void;
}

/** Shows what undoing a swap would change and skip, then does it as a new swap. */
export function RevertSwapModal({ deckId, versionId, versionName, swap, onClose }: Props) {
  const router = useRouter();
  const [preview, setPreview] = useState<RevertPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const url = `${swapsApiUrl(deckId, swap.id)}/revert`;

  useEffect(() => {
    let cancelled = false;
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ versionId, dryRun: true }),
    })
      .then(async (res) => {
        const body = await res.json();
        if (cancelled) return;
        // Such as "already reverted in this version".
        if (res.ok) setPreview(body);
        else setError(body.error);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load what this revert would change.");
      });
    return () => {
      cancelled = true;
    };
  }, [url, versionId]);

  async function revert() {
    setSaving(true);
    setError(null);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ versionId }),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (!res?.ok) {
      setError(body?.error ?? "Could not revert the swap.");
      setSaving(false);
      return;
    }
    onClose();
    router.push(deckPageUrl(deckId, body.versionId, "/swaps"));
    router.refresh();
  }

  return (
    <Modal open onClose={onClose} size="sm">
      <ModalHeader
        title={`Revert ${swap.description ? `"${swap.description}"` : swap.id.slice(0, 8)}`}
        description={`Adds a new version on top of ${versionName}. Later swaps are kept.`}
      />
      <ModalBody className="p-5 space-y-4 text-body">
        {!preview && !error && <p className="text-muted-foreground">Checking the deck…</p>}
        {preview &&
          (preview.cards.length > 0 ? (
            <SwapCardList cards={preview.cards} />
          ) : (
            <p>Nothing to revert: none of these cards are still where the swap left them.</p>
          ))}
        {preview && preview.skipped.length > 0 && (
          <div>
            <p className="font-medium">Skipped</p>
            <ul className="text-muted-foreground">
              {preview.skipped.map((s) => (
                <li key={s.cardId}>
                  {s.name}: {s.reason}
                </li>
              ))}
            </ul>
          </div>
        )}
        {error && <p role="alert" className="text-danger">{error}</p>}
      </ModalBody>
      <div className="flex justify-end gap-2 px-5 py-3 border-t border-border flex-shrink-0">
        <Button variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button size="sm" onClick={revert} disabled={saving || !preview?.cards.length}>
          {saving ? "Reverting…" : "Revert"}
        </Button>
      </div>
    </Modal>
  );
}
