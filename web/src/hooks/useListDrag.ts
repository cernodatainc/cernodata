import * as React from "react";

interface Row {
  id: string;
  top: number;
  bottom: number;
}

interface Start {
  id: string;
  /** Pointer and scroll position when the drag began. */
  y: number;
  scroll: number;
  pointerY: number;
  row: Row;
  /** The other rows of the same group, top to bottom. */
  others: Row[];
  index: number;
  slot: number;
}

export interface ListDrag {
  id: string;
  /** How far the dragged row has moved, in pixels. */
  dy: number;
  /** Where to draw the drop line, or null when dropping would change nothing. */
  line: number | null;
}

const EDGE = 36;
const SCROLL_STEP = 8;

/**
 * Drag to reorder for a scrolling list. Put `scrollRef` on the scrolling box,
 * `listRef` on a positioned wrapper of the rows, and `data-row` / `data-group`
 * on each row. Rows only move within their group.
 */
export function useListDrag(onDrop: (id: string, targetId: string, after: boolean) => void) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const start = React.useRef<Start | null>(null);
  const frame = React.useRef(0);
  const [drag, setDrag] = React.useState<ListDrag | null>(null);

  const update = () => {
    const s = start.current;
    const list = listRef.current;
    const box = scrollRef.current;
    if (!s || !list || !box) return;
    const first = s.others[0];
    const last = s.others[s.others.length - 1];
    // Kept inside its group, so the row cannot stretch the list while scrolling.
    const min = Math.min(0, (first?.top ?? s.row.top) - s.row.top);
    const max = Math.max(0, (last?.bottom ?? s.row.bottom) - s.row.bottom);
    const dy = Math.max(min, Math.min(max, s.pointerY - s.y + box.scrollTop - s.scroll));
    const y = s.pointerY - list.getBoundingClientRect().top;
    s.slot = s.others.filter((r) => (r.top + r.bottom) / 2 < y).length;
    const line = s.slot === s.index ? null : s.slot < s.others.length ? s.others[s.slot].top - 4 : last.bottom + 2;
    setDrag({ id: s.id, dy, line });
  };

  const autoScroll = () => {
    const s = start.current;
    const box = scrollRef.current;
    if (!s || !box) return;
    const r = box.getBoundingClientRect();
    const before = box.scrollTop;
    if (s.pointerY < r.top + EDGE) box.scrollTop -= SCROLL_STEP;
    else if (s.pointerY > r.bottom - EDGE) box.scrollTop += SCROLL_STEP;
    if (box.scrollTop !== before) update();
    frame.current = requestAnimationFrame(autoScroll);
  };

  const end = (commit: boolean) => {
    const s = start.current;
    if (!s) return;
    start.current = null;
    cancelAnimationFrame(frame.current);
    setDrag(null);
    if (!commit || s.slot === s.index) return;
    const before = s.others[s.slot];
    if (before) onDrop(s.id, before.id, false);
    else onDrop(s.id, s.others[s.others.length - 1].id, true);
  };

  React.useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const active = drag !== null;
  React.useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      end(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // `end` only reads refs when it cancels.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const handleProps = (id: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      const list = listRef.current;
      const box = scrollRef.current;
      if (e.button !== 0 || !list || !box) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const top = list.getBoundingClientRect().top;
      const nodes = [...list.querySelectorAll<HTMLElement>("[data-row]")];
      const group = nodes.find((n) => n.dataset.row === id)?.dataset.group;
      const rows = nodes
        .filter((n) => n.dataset.group === group)
        .map((n) => {
          const r = n.getBoundingClientRect();
          return { id: n.dataset.row!, top: r.top - top, bottom: r.bottom - top };
        });
      const index = rows.findIndex((r) => r.id === id);
      if (index < 0) return;
      start.current = {
        id,
        y: e.clientY,
        scroll: box.scrollTop,
        pointerY: e.clientY,
        row: rows[index],
        others: rows.filter((r) => r.id !== id),
        index,
        slot: index,
      };
      setDrag({ id, dy: 0, line: null });
      frame.current = requestAnimationFrame(autoScroll);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!start.current) return;
      start.current.pointerY = e.clientY;
      update();
    },
    onPointerUp: () => end(true),
    onPointerCancel: () => end(false),
  });

  return { scrollRef, listRef, drag, handleProps };
}
