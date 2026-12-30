"use client";

import { useSyncExternalStore } from "react";
import { isActive, subscribeToActivity } from "@/lib/request-activity";
import { cn } from "@/lib/utils";

/**
 * Indeterminate bar shown while any request to the app is in flight. It takes no
 * layout space, and sticks to the top of the viewport once the header scrolls away.
 */
export function LoadingBar() {
  const active = useSyncExternalStore(subscribeToActivity, isActive, () => false);

  return (
    <div className="pointer-events-none sticky top-0 z-50 h-0 flex-shrink-0">
      <div
        role="progressbar"
        aria-label="Loading"
        aria-hidden={!active}
        className={cn(
          "h-0.5 overflow-hidden bg-info-surface-strong transition-opacity",
          // The delay on the way in keeps quick requests from flashing the bar.
          active ? "opacity-100 delay-150 duration-150" : "opacity-0 duration-300",
        )}
      >
        <div className="h-full w-1/3 animate-loading-bar bg-info motion-reduce:w-full motion-reduce:animate-none" />
      </div>
    </div>
  );
}
