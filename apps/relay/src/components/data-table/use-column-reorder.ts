import { useAnnounce } from "@astryxdesign/core/hooks";
import { type KeyboardEvent, type PointerEvent, useMemo, useRef, useState } from "react";

const DRAG_THRESHOLD = 5;

type Session = { key: string; mode: "keyboard" | "pointer"; originalKeys: string[]; fromIndex: number; toIndex: number; pointerId?: number; pointerStartY?: number; hasPointerMoved?: boolean };

// Drag or arrow-key reordering of the column list, as the template does it.
export function useColumnReorder(keys: string[], label: (key: string) => string, commit: (keys: string[]) => void) {
  const announce = useAnnounce();
  const [session, setSessionState] = useState<Session | null>(null);
  // A pointermove reads the session it is continuing before React has re-rendered the previous move.
  const sessionRef = useRef<Session | null>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  // A drag ends in a click the grip must not read as a keyboard pick-up.
  const suppressClick = useRef(false);
  const setSession = (next: Session | null) => {
    sessionRef.current = next;
    setSessionState(next);
  };
  const position = (index: number) => `${index + 1} of ${keys.length}`;

  const move = (key: string, requested: number) => {
    const from = keys.indexOf(key);
    const to = Math.max(0, Math.min(keys.length - 1, requested));
    if (from < 0 || to === from) return;
    const next = [...keys];
    next.splice(from, 1);
    next.splice(to, 0, key);
    commit(next);
    announce(`${label(key)}, position ${position(to)}.`);
  };

  const endPointer = (event: PointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const s = sessionRef.current;
    if (s?.mode !== "pointer" || s.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture?.(event.pointerId);
    setSession(null);
    // A press that never travelled is a click: let it through so the grip still picks up for the keyboard.
    if (cancelled || !s.hasPointerMoved) {
      suppressClick.current = false;
      return;
    }
    // The click lands after this handler, so the flag has to outlive the turn.
    setTimeout(() => (suppressClick.current = false), 0);
    if (s.toIndex === s.fromIndex) return;
    const next = [...s.originalKeys];
    next.splice(s.fromIndex, 1);
    next.splice(s.toIndex, 0, s.key);
    commit(next);
    announce(`${label(s.key)} dropped at position ${position(s.toIndex)}.`);
  };

  const gripProps = (key: string) => ({
    onClick: () => {
      if (suppressClick.current) {
        suppressClick.current = false;
        return;
      }
      const index = keys.indexOf(key);
      if (sessionRef.current?.key === key) {
        setSession(null);
        announce(`${label(key)} dropped at position ${position(index)}.`);
        return;
      }
      setSession({ key, mode: "keyboard", originalKeys: [...keys], fromIndex: index, toIndex: index });
      announce(`${label(key)} picked up, position ${position(index)}. Use the arrow keys to move it, Space or Enter to drop, or Escape to cancel.`);
    },
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      const s = sessionRef.current;
      if (event.key === "Escape" && s?.key === key) {
        // Escape also closes the popover, so the cancel has to end here.
        event.preventDefault();
        event.stopPropagation();
        if (s.originalKeys.join() !== keys.join()) commit(s.originalKeys);
        setSession(null);
        announce(`${label(key)} move cancelled.`);
        return;
      }
      const index = keys.indexOf(key);
      const target = ({ ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: keys.length - 1 } as Record<string, number>)[event.key];
      if (target === undefined) return;
      event.preventDefault();
      move(key, target);
    },
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0 || !rowRefs.current.get(key)) return;
      suppressClick.current = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      const index = keys.indexOf(key);
      setSession({ key, mode: "pointer", originalKeys: [...keys], fromIndex: index, toIndex: index, pointerId: event.pointerId, pointerStartY: event.clientY, hasPointerMoved: false });
    },
    onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
      const s = sessionRef.current;
      if (s?.mode !== "pointer" || s.pointerId !== event.pointerId) return;
      if (!s.hasPointerMoved && Math.abs(event.clientY - (s.pointerStartY ?? 0)) < DRAG_THRESHOLD) return;
      // The dragged row is still in the list, so the insertion point is measured against the other rows.
      const remaining = s.originalKeys.filter((k) => k !== s.key);
      const found = remaining.findIndex((k) => {
        const box = rowRefs.current.get(k)?.getBoundingClientRect();
        return box ? event.clientY < box.top + box.height / 2 : false;
      });
      const toIndex = found < 0 ? remaining.length : found;
      if (s.hasPointerMoved && s.toIndex === toIndex) return;
      setSession({ ...s, hasPointerMoved: true, toIndex });
    },
    onPointerUp: (event: PointerEvent<HTMLButtonElement>) => endPointer(event, false),
    onPointerCancel: (event: PointerEvent<HTMLButtonElement>) => endPointer(event, true),
    onLostPointerCapture: (event: PointerEvent<HTMLButtonElement>) => endPointer(event, true),
  });

  // The insertion line, hidden while the drop would leave the column where it is.
  const drop = useMemo(() => {
    if (session?.mode !== "pointer" || !session.hasPointerMoved || session.toIndex === session.fromIndex) return null;
    const remaining = session.originalKeys.filter((k) => k !== session.key);
    const before = remaining[session.toIndex];
    if (before) return { key: before, position: "before" as const };
    const after = remaining.at(-1);
    return after ? { key: after, position: "after" as const } : null;
  }, [session]);

  return { session, drop, rowRefs, gripProps };
}
