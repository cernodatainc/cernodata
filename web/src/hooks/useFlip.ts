import * as React from "react";

/**
 * FLIP animation for reordered lists: children with data-flip-id glide from
 * their previous position to the new one whenever `deps` change.
 */
export function useFlip<T extends HTMLElement>(deps: unknown): React.RefObject<T | null> {
  const ref = React.useRef<T>(null);
  const prev = React.useRef(new Map<string, number>());
  React.useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = [...root.querySelectorAll<HTMLElement>("[data-flip-id]")];
    const next = new Map<string, number>();
    for (const el of items) {
      const id = el.dataset.flipId!;
      const top = el.getBoundingClientRect().top;
      next.set(id, top);
      const before = prev.current.get(id);
      if (before !== undefined && Math.abs(before - top) > 1) {
        el.animate(
          [{ transform: `translateY(${before - top}px)` }, { transform: "translateY(0)" }],
          { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        );
      }
    }
    prev.current = next;
  }, [deps]);
  return ref;
}
