"use client";

import { useEffect } from "react";
import { syncStaleFeeds } from "@/app/(app)/integrations/actions";

const EVERY_MS = 10 * 60 * 1000;

/** Aggiorna (in silenzio) calendari e Google se vecchi: all'apertura, quando si torna sull'app e ogni 10 minuti. */
export function FeedAutoSync() {
  useEffect(() => {
    const run = () => void syncStaleFeeds().catch(() => undefined);
    const onVisible = () => document.visibilityState === "visible" && run();
    run();
    const id = setInterval(onVisible, EVERY_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return null;
}
