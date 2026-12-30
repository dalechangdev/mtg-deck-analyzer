"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionLabel } from "@/components/ui/section-header";
import { PageShell } from "@/components/ui/shell";
import { Textarea } from "@/components/ui/textarea";
import { DeckSteps } from "./deck-steps";
import { SwapCardRow } from "./swap-card-row";
import { SwapCommanderModal } from "./swap-commander-modal";
import { SwapHistory } from "./swap-history";
import { SwapSearch } from "./swap-search";
import { VersionSwitcher } from "./version-switcher";
import {
  CATEGORY_ORDER,
  SLOT_LABEL,
  getCardCategory,
  isBasicLand,
  type CardData,
  type DeckEntry,
} from "@/lib/commander";
import { deckPageUrl, versionSwapsUrl, type SwapEntry, type VersionSummary } from "@/lib/deck-api";
import { mainCount, type SwapSource } from "@/lib/deck-swap";

/** One incoming source: the cards this deck may run, and how many were left out. */
export type IncomingPile = {
  cards: { card: CardData; quantity: number }[];
  hidden: number;
};

type InSource = Exclude<SwapSource, "MAIN">;
type InPick = { card: CardData; quantity: number; source: InSource };

interface Props {
  deckId: string;
  versionId: string;
  deckName: string;
  entries: DeckEntry[];
  /** Commander colour identity, or null when there is no commander yet. */
  identity: string[] | null;
  potential: IncomingPile;
  wishlist: IncomingPile;
  library: IncomingPile;
  /** Owned cards already in the user's other decks, by card id. */
  usage: Record<string, { owned: number; used: number; decks: string[] }>;
  versions: VersionSummary[];
  history: SwapEntry[];
}

const TABS: { source: InSource; label: string }[] = [
  { source: "POTENTIAL", label: SLOT_LABEL.maybe },
  { source: "WISHLIST", label: SLOT_LABEL.wishlist },
  { source: "LIBRARY", label: "Library" },
  { source: "SEARCH", label: "Search" },
];

const DECK_SIZE = 100;

const matches = (name: string, filter: string) =>
  name.toLowerCase().includes(filter.trim().toLowerCase());

function localToday(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The browser's date. Empty during server render, which can't know the timezone. */
function useToday(): string {
  return useSyncExternalStore(
    () => () => {},
    localToday,
    () => ""
  );
}

/** Pick cards out and in, then apply them together as a new version. */
export function SwapView({
  deckId,
  versionId,
  deckName,
  entries,
  identity,
  potential,
  wishlist,
  library,
  usage,
  versions,
  history,
}: Props) {
  const router = useRouter();
  const today = useToday();
  const [outs, setOuts] = useState<ReadonlyMap<string, number>>(new Map());
  const [ins, setIns] = useState<ReadonlyMap<string, InPick>>(new Map());
  const [tab, setTab] = useState<InSource>("POTENTIAL");
  const [outFilter, setOutFilter] = useState("");
  const [inFilter, setInFilter] = useState("");
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [swappingCommander, setSwappingCommander] = useState(false);

  const mainCards = useMemo(() => entries.filter((e) => e.slot === "main"), [entries]);
  const swappable = useMemo(() => mainCards.filter((e) => !e.isCommander), [mainCards]);
  const mainById = useMemo(() => new Map(mainCards.map((e) => [e.cardId, e])), [mainCards]);
  const commander = entries.find((e) => e.isCommander) ?? null;

  const outCount = [...outs.values()].reduce((sum, n) => sum + n, 0);
  const inCount = [...ins.values()].reduce((sum, p) => sum + p.quantity, 0);
  const size = mainCount(entries);
  const nextSize = size - outCount + inCount;

  /** Zero clears the pick. A card can't be on both sides, so picking one clears the other. */
  function pickOut(cardId: string, quantity: number) {
    setError(null);
    setOuts((prev) => {
      const next = new Map(prev);
      if (quantity > 0) next.set(cardId, quantity);
      else next.delete(cardId);
      return next;
    });
    if (quantity > 0 && ins.has(cardId)) pickIn(ins.get(cardId)!.card, 0, "SEARCH");
  }

  function pickIn(card: CardData, quantity: number, source: InSource) {
    setError(null);
    setIns((prev) => {
      const next = new Map(prev);
      if (quantity > 0) next.set(card.cardId, { card, quantity, source });
      else next.delete(card.cardId);
      return next;
    });
    if (quantity > 0 && outs.has(card.cardId)) pickOut(card.cardId, 0);
  }

  function warning(cardId: string, quantity: number): string | null {
    const use = usage[cardId];
    if (!use || use.used + Math.max(quantity, 1) <= use.owned) return null;
    return `You own ${use.owned}, and ${use.used} already in ${use.decks.join(", ")}`;
  }

  async function apply() {
    setSaving(true);
    setError(null);
    const swappedAt = pickedDate ?? today;
    const res = await fetch(versionSwapsUrl(deckId, versionId), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        out: [...outs].map(([cardId, quantity]) => ({ cardId, quantity })),
        in: [...ins.values()].map(({ card, quantity, source }) => ({
          cardId: card.cardId,
          quantity,
          source,
        })),
        description: description.trim() || null,
        ...(swappedAt && { swappedAt }),
      }),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (!res?.ok) {
      setError(body?.error ?? "Could not apply the swap. Your picks are still here.");
      setSaving(false);
      return;
    }
    router.push(deckPageUrl(deckId, body.versionId, "/swaps"));
    router.refresh();
  }

  function incomingRow(card: CardData, available: number, source: InSource) {
    const basic = isBasicLand(card.typeLine);
    const parked = source === "POTENTIAL" || source === "WISHLIST";
    return (
      <SwapCardRow
        key={card.cardId}
        card={card}
        direction="in"
        quantity={ins.get(card.cardId)?.quantity ?? 0}
        // A pile's basics move together; elsewhere you choose how many.
        max={basic && !parked ? 99 : available}
        step={basic && !parked ? 1 : available}
        note={!basic && mainById.has(card.cardId) ? "In deck" : undefined}
        disabled={!basic && mainById.has(card.cardId)}
        warning={warning(card.cardId, ins.get(card.cardId)?.quantity ?? 0)}
        onChange={(quantity) => pickIn(card, quantity, source)}
      />
    );
  }

  const piles = { POTENTIAL: potential, WISHLIST: wishlist, LIBRARY: library };
  const pile = tab === "SEARCH" ? null : piles[tab];
  const visible = pile?.cards.filter(({ card }) => matches(card.name, inFilter)) ?? [];

  return (
    <div>
      {swappingCommander && (
        <SwapCommanderModal
          deckId={deckId}
          versionId={versionId}
          deckName={deckName}
          entries={entries}
          onClose={() => setSwappingCommander(false)}
        />
      )}

      <div className="flex flex-wrap items-center gap-3 px-4 py-2 border-b border-border">
        <h1 className="text-ui font-semibold truncate">{deckName}</h1>
        <VersionSwitcher deckId={deckId} versionId={versionId} versions={versions} />
        <Button
          variant="outline"
          size="sm"
          className="ml-auto"
          disabled={!commander}
          onClick={() => setSwappingCommander(true)}
        >
          Swap commander
        </Button>
      </div>

      <DeckSteps
        deckId={deckId}
        versionId={versionId}
        current="swaps"
        commanderName={commander?.name ?? null}
        potentialCount={entries.reduce((n, e) => (e.slot === "maybe" ? n + e.quantity : n), 0)}
        mainCount={size}
      />

      <PageShell>
        {identity === null ? (
          <p className="text-ui">
            Swaps only offer cards in your commander&apos;s colours.{" "}
            <Link
              href={deckPageUrl(deckId, versionId, "", { step: "commander" })}
              className="underline underline-offset-4"
            >
              Choose a commander first.
            </Link>
          </p>
        ) : (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              <section aria-label="Cards going out" className="flex h-[32rem] flex-col rounded-xl border border-border bg-card">
                <div className="flex items-center gap-3 border-b border-border p-3">
                  <h2 className="text-ui font-medium">Out</h2>
                  <Input
                    value={outFilter}
                    onChange={(e) => setOutFilter(e.target.value)}
                    placeholder="Filter the main deck…"
                    aria-label="Filter the main deck"
                    className="h-8 text-body"
                  />
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto p-2">
                  {swappable.length === 0 && (
                    <p className="p-2 text-body text-muted-foreground">The main deck has no cards to swap out.</p>
                  )}
                  {CATEGORY_ORDER.map((category) => {
                    const cards = swappable.filter(
                      (e) => getCardCategory(e.typeLine) === category && matches(e.name, outFilter)
                    );
                    if (cards.length === 0) return null;
                    return (
                      <div key={category} className="mb-3">
                        <SectionLabel>{category}</SectionLabel>
                        <ul>
                          {cards.map((entry) => (
                            <SwapCardRow
                              key={entry.cardId}
                              card={entry}
                              direction="out"
                              quantity={outs.get(entry.cardId) ?? 0}
                              max={entry.quantity}
                              step={isBasicLand(entry.typeLine) ? 1 : entry.quantity}
                              note={entry.quantity > 1 ? `${entry.quantity} in deck` : undefined}
                              onChange={(quantity) => pickOut(entry.cardId, quantity)}
                            />
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section aria-label="Cards coming in" className="flex h-[32rem] flex-col rounded-xl border border-border bg-card">
                <div className="space-y-2 border-b border-border p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="mr-1.5 text-ui font-medium">In</h2>
                    {TABS.map(({ source, label }) => (
                      <Button
                        key={source}
                        size="xs"
                        variant={tab === source ? "default" : "outline"}
                        aria-pressed={tab === source}
                        onClick={() => setTab(source)}
                      >
                        {label}
                        {source !== "SEARCH" && ` (${piles[source].cards.length})`}
                      </Button>
                    ))}
                  </div>
                  {pile && (
                    <Input
                      value={inFilter}
                      onChange={(e) => setInFilter(e.target.value)}
                      placeholder="Filter by name…"
                      aria-label="Filter incoming cards"
                      className="h-8 text-body"
                    />
                  )}
                </div>
                {pile ? (
                  <div className="min-h-0 flex-1 overflow-y-auto p-2">
                    {visible.length === 0 && (
                      <p className="p-2 text-body text-muted-foreground">
                        {inFilter ? "No cards match this filter." : "No cards here to swap in."}
                      </p>
                    )}
                    <ul>{visible.map(({ card, quantity }) => incomingRow(card, quantity, tab))}</ul>
                    {pile.hidden > 0 && (
                      <p className="p-2 text-label text-muted-foreground">
                        {`${pile.hidden} hidden: not Commander-legal, or outside your commander's colours.`}
                      </p>
                    )}
                  </div>
                ) : (
                  <SwapSearch identity={identity} renderCard={(card) => incomingRow(card, 1, "SEARCH")} />
                )}
              </section>
            </div>

            <section
              aria-label="This swap"
              className="sticky bottom-0 z-10 space-y-3 rounded-xl border border-border bg-card p-4 shadow-lg"
            >
              {(outs.size > 0 || ins.size > 0) && (
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                  {[...outs].map(([cardId, quantity]) => (
                    <Pick
                      key={cardId}
                      sign="−"
                      name={mainById.get(cardId)?.name ?? cardId}
                      quantity={quantity}
                      onRemove={() => pickOut(cardId, 0)}
                    />
                  ))}
                  {[...ins.values()].map(({ card, quantity }) => (
                    <Pick
                      key={card.cardId}
                      sign="+"
                      name={card.name}
                      quantity={quantity}
                      warning={warning(card.cardId, quantity)}
                      onRemove={() => pickIn(card, 0, "SEARCH")}
                    />
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label htmlFor="swap-date">Date</Label>
                  <Input
                    id="swap-date"
                    type="date"
                    value={pickedDate ?? today}
                    max={today || undefined}
                    onChange={(e) => setPickedDate(e.target.value || null)}
                    className="h-8 w-40 text-body"
                  />
                </div>
                <div className="min-w-48 flex-1 space-y-1">
                  <Label htmlFor="swap-description">Description (optional)</Label>
                  <Textarea
                    id="swap-description"
                    value={description}
                    maxLength={2000}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Why these cards?"
                    rows={1}
                    className="field-sizing-fixed min-h-8 resize-none py-1 text-body md:text-body"
                  />
                </div>
                <div className="text-body">
                  <div>
                    <span className="font-mono">{outCount}</span> out,{" "}
                    <span className="font-mono">{inCount}</span> in
                  </div>
                  <div className={nextSize === DECK_SIZE ? "text-success" : "text-warning"}>
                    <span className="font-mono">
                      {nextSize} / {DECK_SIZE}
                    </span>{" "}
                    after swap
                  </div>
                </div>
                <Button onClick={apply} disabled={saving || outCount + inCount === 0}>
                  {saving ? "Applying…" : "Apply swap"}
                </Button>
              </div>
              {error && (
                <p role="alert" className="text-body text-danger">
                  {error}
                </p>
              )}
            </section>
          </>
        )}

        <SwapHistory deckId={deckId} versionId={versionId} versions={versions} history={history} />
      </PageShell>
    </div>
  );
}

function Pick({
  sign,
  name,
  quantity,
  warning,
  onRemove,
}: {
  sign: "+" | "−";
  name: string;
  quantity: number;
  warning?: string | null;
  onRemove: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onRemove}
      title={warning ?? undefined}
      aria-label={`Remove ${name} from this swap`}
      className={`rounded-full border px-2 py-0.5 text-label hover:bg-muted ${
        warning ? "border-warning" : "border-border"
      }`}
    >
      <span className={sign === "+" ? "text-success" : "text-danger"}>{sign}</span>{" "}
      {quantity > 1 && `${quantity} `}
      {name} <span aria-hidden>✕</span>
    </button>
  );
}
