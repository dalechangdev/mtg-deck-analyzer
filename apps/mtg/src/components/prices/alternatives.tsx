"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal, ModalBody, ModalHeader } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { ALTERNATIVES_PAGE_SIZE, type Alternative, type AlternativesResponse } from "@/lib/card-alternatives";
import { COLOR_LABELS, COLOR_ORDER } from "@/lib/mtg-styles";
import { formatCents } from "@/lib/price-summary";

/** The row the modal was opened from. */
type Target = { id: string; name: string; priceLabel: string | null };

const OpenAlternatives = createContext<(target: Target) => void>(() => {});

/** Holds the one modal every row's button opens, so rows don't each carry the list. */
export function AlternativesProvider({
  commanderIds,
  listIds,
  children,
}: {
  commanderIds: string[];
  /** Cards already in the list, marked as such among the alternatives. */
  listIds: string[];
  children: React.ReactNode;
}) {
  const [target, setTarget] = useState<Target | null>(null);
  return (
    <OpenAlternatives value={setTarget}>
      {children}
      {target && (
        <AlternativesModal
          target={target}
          commanderIds={commanderIds}
          listIds={listIds}
          onClose={() => setTarget(null)}
        />
      )}
    </OpenAlternatives>
  );
}

export function AlternativesButton(target: Target) {
  const open = useContext(OpenAlternatives);
  return (
    <Button
      variant="outline"
      size="xs"
      aria-haspopup="dialog"
      aria-label={`Find alternatives to ${target.name}`}
      onClick={() => open(target)}
    >
      Alternatives
    </Button>
  );
}

function AlternativesModal({
  target,
  commanderIds,
  listIds,
  onClose,
}: {
  target: Target;
  commanderIds: string[];
  listIds: string[];
  onClose: () => void;
}) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AlternativesResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const commanders = commanderIds.join(",");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), commanders });
    fetch(`/api/cards/${target.id}/alternatives?${params}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error("request failed");
        return res.json() as Promise<AlternativesResponse>;
      })
      .then((next) => {
        if (!controller.signal.aborted) setData(next);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [target.id, commanders, page, attempt]);

  // Paging keeps the last response, so the tags stay put while cards reload.
  const loading = !failed && data?.page !== page;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const inList = new Set(listIds);

  function goTo(next: number) {
    setFailed(false);
    setPage(next);
    bodyRef.current?.scrollTo({ top: 0 });
  }

  return (
    <Modal open onClose={onClose} size="lg">
      <ModalHeader
        title={`Alternatives to ${target.name}`}
        description={target.priceLabel ? `${target.priceLabel} on Ítaca` : "No Ítaca price"}
      />
      <ModalBody ref={bodyRef} className="space-y-5 p-5">
        <section className="space-y-2">
          <h3 className="text-label font-medium uppercase tracking-wide text-muted-foreground">Scryfall tags</h3>
          {data ? (
            <TagList tags={data.tags} />
          ) : (
            !failed && <Skeleton className="h-12 w-full" />
          )}
        </section>

        <section className="space-y-3" aria-busy={loading}>
          <div>
            <h3 className="text-label font-medium uppercase tracking-wide text-muted-foreground">
              Cards with these tags{data && ` (${data.total})`}
            </h3>
            {data && (
              <p className="text-body text-muted-foreground">
                Best match first; rarer tags count for more. {describeIdentity(data.colorIdentity)} cards only,
                {commanders ? " to fit your commander." : " to fit this card's colors."}{" "}
                Prices are the cheapest Cardmarket printing, not Ítaca&apos;s.
              </p>
            )}
          </div>

          {failed ? (
            <div className="flex items-center gap-3">
              <p className="text-ui text-destructive" role="alert">Couldn&apos;t load alternatives.</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFailed(false);
                  setAttempt((n) => n + 1);
                }}
              >
                Try again
              </Button>
            </div>
          ) : !loading && data?.total === 0 ? (
            <p className="text-ui text-muted-foreground">
              {data.tags.some((t) => t.usedForMatching)
                ? "No other card shares enough of these tags."
                : "This card has no tags to match on."}
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
              {loading || !data
                ? Array.from({ length: ALTERNATIVES_PAGE_SIZE }, (_, i) => (
                    <li key={i}>
                      <Skeleton className="aspect-[63/88] w-full rounded-xl" />
                    </li>
                  ))
                : data.alternatives.map((card) => (
                    <AlternativeCard key={card.id} card={card} inList={inList.has(card.id)} />
                  ))}
            </ul>
          )}
        </section>
      </ModalBody>

      {pages > 1 && (
        <nav
          aria-label="Alternatives pages"
          className="flex flex-shrink-0 items-center justify-center gap-4 border-t border-border px-5 py-3"
        >
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => goTo(page - 1)}>
            Previous
          </Button>
          <span className="text-body tabular-nums text-muted-foreground">
            Page {page} of {pages}
          </span>
          <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => goTo(page + 1)}>
            Next
          </Button>
        </nav>
      )}
    </Modal>
  );
}

function TagList({ tags }: { tags: AlternativesResponse["tags"] }) {
  if (tags.length === 0) return <p className="text-ui text-muted-foreground">Scryfall has no tags for this card.</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {tags.map((t) => (
        <li key={t.slug}>
          <Badge
            variant={t.usedForMatching ? "secondary" : "outline"}
            className={t.usedForMatching ? undefined : "border-dashed text-muted-foreground"}
            title={
              [t.description, t.usedForMatching ? null : "Not used for matching: doesn't describe what the card does"]
                .filter(Boolean)
                .join("\n") || undefined
            }
          >
            {t.label}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

function AlternativeCard({ card, inList }: { card: Alternative; inList: boolean }) {
  const image = card.imageUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={card.imageUrl} alt="" loading="lazy" className="aspect-[63/88] w-full rounded-xl object-cover shadow-md" />
  ) : (
    <div className="flex aspect-[63/88] w-full items-center justify-center rounded-xl bg-muted p-3 text-center text-body text-muted-foreground">
      {card.typeLine}
    </div>
  );
  return (
    <li className="min-w-0 space-y-1 text-body">
      {card.scryfallUri ? (
        <a
          href={card.scryfallUri}
          target="_blank"
          rel="noreferrer"
          className="block space-y-1 font-medium underline-offset-2 hover:underline"
        >
          {image}
          <span className="block">{card.name}</span>
        </a>
      ) : (
        <>
          {image}
          <span className="block font-medium">{card.name}</span>
        </>
      )}
      <p className="flex justify-between gap-2 tabular-nums">
        <span>{card.priceCents != null ? formatCents(card.priceCents, "EUR") : "No price"}</span>
        <span className="text-muted-foreground">{Math.round(card.match * 100)}% match</span>
      </p>
      <p className="truncate text-muted-foreground" title={card.sharedTags.join(", ")}>
        {card.sharedTags.join(", ")}
      </p>
      {inList && <Badge variant="outline">Already in list</Badge>}
    </li>
  );
}

function describeIdentity(identity: string[]) {
  if (identity.length === 0) return "Colorless";
  return COLOR_ORDER.filter((c) => identity.includes(c)).map((c) => COLOR_LABELS[c]).join("/");
}
