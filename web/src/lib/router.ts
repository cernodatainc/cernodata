/**
 * Minimal hash router. The document id lives in the URL, so every screen
 * reads its document from the route instead of from shared "current" state.
 * Browser back and forward work, and links can be shared within a session.
 */
import { useSyncExternalStore } from "react";
import type { StepId } from "@/core/types";

export type Route = { name: "home"; folderId?: string } | { name: "doc"; id: string; step: StepId; page?: number };

const STEPS: StepId[] = ["plan", "evaluate", "results"];

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "d" && parts[1]) {
    const step = STEPS.includes(parts[2] as StepId) ? (parts[2] as StepId) : "plan";
    const page = Number(parts[3]);
    return { name: "doc", id: decodeURIComponent(parts[1]), step, page: Number.isInteger(page) && page > 0 ? page : undefined };
  }
  if (parts[0] === "f" && parts[1]) return { name: "home", folderId: decodeURIComponent(parts[1]) };
  return { name: "home" };
}

export function hrefFor(route: Route): string {
  if (route.name === "home") return route.folderId ? `#/f/${encodeURIComponent(route.folderId)}` : "#/";
  const base = `#/d/${encodeURIComponent(route.id)}/${route.step}`;
  return route.page ? `${base}/${route.page}` : base;
}

export function navigate(route: Route, opts: { replace?: boolean } = {}): void {
  const href = hrefFor(route);
  if (window.location.hash === href) return;
  if (opts.replace) window.history.replaceState(null, "", href);
  else window.history.pushState(null, "", href);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

function subscribe(cb: () => void): () => void {
  window.addEventListener("hashchange", cb);
  window.addEventListener("popstate", cb);
  return () => {
    window.removeEventListener("hashchange", cb);
    window.removeEventListener("popstate", cb);
  };
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseHash(hash);
}
