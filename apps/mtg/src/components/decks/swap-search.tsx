"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdvancedSearchModal } from "./advanced-search-modal";
import {
  activeFilterChips,
  cardQueryToParams,
  clearFilter,
  emptyQuery,
  type CardQuery,
} from "@/lib/card-search";
import type { CardData } from "@/lib/commander";

const PAGE_SIZE = 30;

interface Props {
  /** The commander's colours. */
  identity: string[];
  renderCard: (card: CardData) => ReactNode;
}

/**
 * Card search limited to what the deck may run. The limits are applied to every
 * query sent, so the advanced modal can't widen them.
 */
export function SwapSearch({ identity, renderCard }: Props) {
  const colors = identity.join("");
  const base = useMemo(
    () =>
      emptyQuery({
        commanderLegal: true,
        // "C" asks for colourless cards only; an empty list would mean no limit.
        identity: colors ? colors.split("") : ["C"],
        identityMode: "atmost",
      }),
    [colors]
  );
  const limit = useCallback(
    (query: CardQuery): CardQuery => ({
      ...query,
      commanderLegal: true,
      identity: base.identity,
      identityMode: base.identityMode,
    }),
    [base]
  );

  const [query, setQuery] = useState(base);
  const [page, setPage] = useState(1);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [result, setResult] = useState<{ key: string; cards: CardData[]; total: number } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);

  const search = cardQueryToParams(limit(query)).toString();
  const key = `${search}&limit=${PAGE_SIZE}&page=${page}`;

  function change(next: CardQuery) {
    setQuery(limit(next));
    setPage(1);
  }

  useEffect(() => {
    // Aborting drops a slow earlier response that would overwrite a newer one.
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/cards?${key}`, { signal: controller.signal });
        if (!res.ok) throw new Error();
        const cards: CardData[] = await res.json();
        setResult({ key, cards, total: Number(res.headers.get("X-Total-Count") ?? 0) });
      } catch {
        if (!controller.signal.aborted) setFailedKey(key);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key]);

  const previewCount = useCallback(
    async (draft: CardQuery) => {
      const res = await fetch(`/api/cards?${cardQueryToParams(limit(draft))}&limit=1`);
      return res.ok ? Number(res.headers.get("X-Total-Count") ?? 0) : 0;
    },
    [limit]
  );

  const chips = activeFilterChips(query, base).filter((chip) => chip.key !== "name");
  const failed = failedKey === key;
  const loading = result?.key !== key && !failed;
  const pages = Math.max(1, Math.ceil((result?.total ?? 0) / PAGE_SIZE));

  return (
    <>
      <AdvancedSearchModal
        open={advancedOpen}
        query={query}
        base={base}
        onClose={() => setAdvancedOpen(false)}
        onApply={(next) => {
          change(next);
          setAdvancedOpen(false);
        }}
        previewCount={previewCount}
      />
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <Input
          value={query.name}
          onChange={(e) => change({ ...query, name: e.target.value })}
          placeholder="Search cards…"
          aria-label="Search cards"
          className="h-8 min-w-40 flex-1 text-body"
        />
        <Button variant="outline" size="sm" onClick={() => setAdvancedOpen(true)}>
          Advanced search
        </Button>
        {chips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            title="Remove this filter"
            onClick={() => change(clearFilter(query, chip.key, base))}
            className="rounded-full border border-border px-2 py-0.5 text-label text-muted-foreground hover:text-foreground"
          >
            {chip.label} <span aria-hidden>✕</span>
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2" aria-busy={loading}>
        {failed && <p className="p-2 text-body text-danger">Search failed. Change the search to try again.</p>}
        {!failed && !result && <p className="p-2 text-body text-muted-foreground">Loading…</p>}
        {!failed && result?.cards.length === 0 && (
          <p className="p-2 text-body text-muted-foreground">No cards match.</p>
        )}
        {!failed && <ul className={loading ? "opacity-60" : undefined}>{result?.cards.map(renderCard)}</ul>}
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-center gap-2 border-t border-border px-3 py-1.5 text-label text-muted-foreground">
          <Button variant="outline" size="xs" disabled={page === 1} onClick={() => setPage(page - 1)}>
            ‹ Prev
          </Button>
          Page {page} of {pages.toLocaleString("en")}
          <Button variant="outline" size="xs" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Next ›
          </Button>
        </div>
      )}
    </>
  );
}
