"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Two clicks: the first arms it. The deck can be restored from "Deleted decks". */
export function DeleteDeckButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");

  async function onClick() {
    if (!armed) {
      setArmed(true);
      return;
    }
    setState("busy");
    const res = await fetch(`/api/decks/${id}`, { method: "DELETE" }).catch(() => null);
    setArmed(false);
    setState(res?.ok ? "idle" : "failed");
    if (res?.ok) router.refresh();
  }

  return (
    <Button
      variant={armed ? "destructive" : "outline"}
      size="xs"
      aria-label={armed ? `Confirm deleting ${name}` : `Delete ${name}`}
      onClick={onClick}
      onBlur={() => setArmed(false)}
      disabled={state === "busy"}
      className={cn(
        "absolute top-2 right-2 transition-opacity focus-visible:opacity-100",
        // Hover can't reveal it on a touch screen, so there it is always shown.
        !armed && state === "idle" && "pointer-fine:opacity-0 group-hover:opacity-100"
      )}
    >
      {state === "failed" ? "Failed, retry" : armed ? "Click again to delete" : "Delete"}
    </Button>
  );
}

export function RestoreDeckButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");

  async function restore() {
    setState("busy");
    const res = await fetch(`/api/decks/${id}/restore`, { method: "POST" }).catch(() => null);
    setState(res?.ok ? "idle" : "failed");
    if (res?.ok) router.refresh();
  }

  return (
    <Button
      variant="outline"
      size="xs"
      aria-label={`Restore ${name}`}
      disabled={state === "busy"}
      onClick={restore}
    >
      {state === "failed" ? "Failed, retry" : "Restore"}
    </Button>
  );
}
