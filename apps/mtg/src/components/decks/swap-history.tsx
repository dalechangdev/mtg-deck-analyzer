"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { RevertSwapModal } from "./revert-swap-modal";
import { SwapCardList } from "./swap-card-list";
import {
  compareUrl,
  deckPageUrl,
  shortVersionName,
  swapsApiUrl,
  type SwapEntry,
  type VersionSummary,
} from "@/lib/deck-api";

interface Props {
  deckId: string;
  versionId: string;
  versions: VersionSummary[];
  history: SwapEntry[];
}

const shortId = (id: string) => id.slice(0, 8);

export function SwapHistory({ deckId, versionId, versions, history }: Props) {
  const [reverting, setReverting] = useState<SwapEntry | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const viewing = versions.find((v) => v.id === versionId);

  return (
    <section aria-label="Swap history" className="space-y-3">
      {reverting && (
        <RevertSwapModal
          deckId={deckId}
          versionId={versionId}
          versionName={viewing ? shortVersionName(viewing.name) : "this version"}
          swap={reverting}
          onClose={() => setReverting(null)}
        />
      )}

      <h2 className="text-ui font-medium">History</h2>
      {history.length === 0 && (
        <p className="text-body text-muted-foreground">No swaps yet. Each one you apply is kept here.</p>
      )}

      <ol className="space-y-2">
        {history.map((swap) => (
          <li
            key={swap.id}
            id={`swap-${swap.id}`}
            className="scroll-mt-16 space-y-3 rounded-xl border border-border bg-card p-4 target:border-primary"
          >
            {editingId === swap.id ? (
              <EditForm deckId={deckId} swap={swap} onDone={() => setEditingId(null)} />
            ) : (
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-body">
                <span className="font-mono text-muted-foreground">{shortId(swap.id)}</span>
                <span className="text-muted-foreground">{swap.swappedAt}</span>
                <span className="min-w-0 whitespace-pre-wrap break-words font-medium">
                  {swap.description ?? <span className="font-normal text-muted-foreground">No description</span>}
                </span>
                {swap.toVersion.id === versionId && (
                  <span className="rounded-full bg-primary/10 px-1.5 text-label text-primary">Viewing</span>
                )}
                {swap.revertsSwapId && (
                  <a href={`#swap-${swap.revertsSwapId}`} className="text-label text-muted-foreground underline">
                    reverts {shortId(swap.revertsSwapId)}
                  </a>
                )}
                {swap.revertedByIds.map((id) => (
                  <a key={id} href={`#swap-${id}`} className="text-label text-muted-foreground underline">
                    reverted by {shortId(id)}
                  </a>
                ))}
              </div>
            )}

            <SwapCardList cards={swap.cards} />

            <div className="flex flex-wrap gap-2">
              <Link
                href={deckPageUrl(deckId, swap.toVersion.id)}
                className={buttonVariants({ variant: "outline", size: "xs" })}
              >
                Open version
              </Link>
              <Link
                href={compareUrl(deckId, swap.toVersion.id, swap.fromVersion.id)}
                className={buttonVariants({ variant: "outline", size: "xs" })}
              >
                Compare with {shortVersionName(swap.fromVersion.name)}
              </Link>
              {editingId !== swap.id && (
                <Button variant="outline" size="xs" onClick={() => setEditingId(swap.id)}>
                  Edit details
                </Button>
              )}
              <Button variant="destructive" size="xs" className="ml-auto" onClick={() => setReverting(swap)}>
                Revert
              </Button>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Date and description only: what was swapped is fixed once applied. */
function EditForm({ deckId, swap, onDone }: { deckId: string; swap: SwapEntry; onDone: () => void }) {
  const router = useRouter();
  const [date, setDate] = useState(swap.swappedAt);
  const [description, setDescription] = useState(swap.description ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    const res = await fetch(swapsApiUrl(deckId, swap.id), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ swappedAt: date, description: description.trim() || null }),
    }).catch(() => null);
    if (!res?.ok) {
      const body = await res?.json().catch(() => null);
      setError(body?.error ?? "Could not save.");
      setSaving(false);
      return;
    }
    onDone();
    router.refresh();
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-start gap-2">
        <Input
          type="date"
          aria-label="Swap date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="h-8 w-40 text-body"
        />
        <Textarea
          aria-label="Swap description"
          value={description}
          maxLength={2000}
          rows={2}
          onChange={(e) => setDescription(e.target.value)}
          className="field-sizing-fixed min-h-0 min-w-48 flex-1 resize-none text-body md:text-body"
        />
        <Button size="sm" onClick={save} disabled={saving || !date}>
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button size="sm" variant="outline" onClick={onDone}>
          Cancel
        </Button>
      </div>
      {error && <p role="alert" className="text-body text-danger">{error}</p>}
    </div>
  );
}
