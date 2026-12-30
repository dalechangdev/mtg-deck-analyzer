"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal, ModalBody, ModalHeader } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { ALTERNATIVES_PAGE_SIZE, type Alternative, type AlternativesResponse, type ComparedCard } from "@/lib/card-alternatives";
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
  const resultsRef = useRef<HTMLElement>(null);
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
    // The column itself scrolls when side by side, the modal body when stacked.
    resultsRef.current?.scrollTo({ top: 0 });
    resultsRef.current?.scrollIntoView({ block: "start" });
  }

  return (
    <Modal open onClose={onClose} size="xl" className="md:h-[85vh]">
      <ModalHeader title={`Alternatives to ${target.name}`} />
      {/* Side by side, each column scrolls on its own so the original stays in
          view; stacked on a narrow screen, the whole body scrolls. */}
      <ModalBody className="md:flex md:overflow-hidden">
        <aside className="space-y-5 border-b border-border p-5 md:w-72 md:flex-shrink-0 md:overflow-y-auto md:border-r md:border-b-0">
          <OriginalCard target={target} card={data?.card ?? null} failed={failed} />
          <section className="space-y-2">
            <h3 className="text-label font-medium uppercase tracking-wide text-muted-foreground">Scryfall tags</h3>
            {data ? <TagList tags={data.tags} /> : !failed && <Skeleton className="h-12 w-full" />}
          </section>
        </aside>

        <section
          ref={resultsRef}
          className="space-y-3 p-5 md:min-w-0 md:flex-1 md:overflow-y-auto"
          aria-busy={loading}
        >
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
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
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

/** What the alternatives are measured against: the image, and both prices. */
function OriginalCard({ target, card, failed }: { target: Target; card: ComparedCard | null; failed: boolean }) {
  return (
    <section className="space-y-2" aria-label="Original card">
      <div className="mx-auto w-48 space-y-1 text-body md:w-full">
        {card ? <CardFace card={card} /> : !failed && <Skeleton className="aspect-[63/88] w-full rounded-xl" />}
      </div>
      <dl className="space-y-1 text-ui tabular-nums">
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Ítaca</dt>
          <dd>{target.priceLabel ?? "No price"}</dd>
        </div>
        {card && (
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Cardmarket</dt>
            <dd>{card.priceCents != null ? formatCents(card.priceCents, "EUR") : "No price"}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}

/** Image and name, linking to Scryfall when we have the page. */
function CardFace({ card }: { card: ComparedCard }) {
  const face = (
    <>
      {card.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.imageUrl} alt="" loading="lazy" className="aspect-[63/88] w-full rounded-xl object-cover shadow-md" />
      ) : (
        <div className="flex aspect-[63/88] w-full items-center justify-center rounded-xl bg-muted p-3 text-center text-body text-muted-foreground">
          {card.typeLine}
        </div>
      )}
      <span className="block">{card.name}</span>
    </>
  );
  if (!card.scryfallUri) return <div className="space-y-1 font-medium">{face}</div>;
  return (
    <a
      href={card.scryfallUri}
      target="_blank"
      rel="noreferrer"
      className="block space-y-1 font-medium underline-offset-2 hover:underline"
    >
      {face}
    </a>
  );
}

function AlternativeCard({ card, inList }: { card: Alternative; inList: boolean }) {
  return (
    <li className="min-w-0 space-y-1 text-body">
      <CardFace card={card} />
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
