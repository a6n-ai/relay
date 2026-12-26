import { useRef, useState, type KeyboardEvent } from "react";

/** Tab list state: arrow keys move, Home and End jump, and selection follows focus. `ids` name the tabs in order. */
export function useTabs(ids: readonly string[]) {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: KeyboardEvent) {
    const next = { ArrowDown: active + 1, ArrowRight: active + 1, ArrowUp: active - 1, ArrowLeft: active - 1, Home: 0, End: ids.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const i = (next + ids.length) % ids.length;
    setActive(i);
    refs.current[i]?.focus();
  }

  return {
    tab: (i: number) => ({
      ref: (el: HTMLButtonElement | null) => {
        refs.current[i] = el;
      },
      type: "button" as const,
      role: "tab",
      id: `tab-${ids[i]}`,
      "aria-controls": `panel-${ids[i]}`,
      "aria-selected": i === active,
      tabIndex: i === active ? 0 : -1,
      onClick: () => setActive(i),
      onKeyDown,
    }),
    panel: (i: number) => ({
      role: "tabpanel",
      id: `panel-${ids[i]}`,
      "aria-labelledby": `tab-${ids[i]}`,
      "data-active": i === active ? "" : undefined,
    }),
  };
}
