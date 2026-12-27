import type { EmailValue } from "@foundry/editor/client";
import { useEffect, useRef, useState } from "react";

export type DraftStatus = "saved" | "saving" | "unsaved" | "failed" | "conflict";
type Save = (input: { rev: number; value: EmailValue; keep?: "session" | "conversion" }) => Promise<{ rev: number }>;

const PAUSE_MS = 1000;
const CHANGED = new Set(["template changed", "campaign changed", "page changed"]);
/** The server's refusal of a save made from an older copy. */
export const isConflict = (err: unknown) => err instanceof Error && CHANGED.has(err.message);

/** Saves the draft a second after typing stops, one save at a time, each naming the revision it started from. */
export function useDraft({ value: first, rev: firstRev, keepFirst, save }: { value: EmailValue; rev: number; keepFirst: boolean; save: Save }) {
  const [value, setValue] = useState(first);
  const [status, setStatus] = useState<DraftStatus>("saved");
  const rev = useRef(firstRev);
  const waiting = useRef<EmailValue | null>(null);
  const keep = useRef<"session" | "conversion" | undefined>(keepFirst ? "session" : undefined);
  const conflicted = useRef<unknown>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const latestSave = useRef(save);
  useEffect(() => {
    latestSave.current = save;
  });

  async function saveWaiting(): Promise<void> {
    if (conflicted.current) throw conflicted.current;
    while (waiting.current) {
      const next = waiting.current;
      const kept = keep.current;
      waiting.current = null;
      setStatus("saving");
      try {
        rev.current = (await latestSave.current({ rev: rev.current, value: next, keep: kept })).rev;
        if (keep.current === kept) keep.current = undefined;
      } catch (err) {
        // Newer typing wins over the copy that failed.
        waiting.current ??= next;
        conflicted.current = isConflict(err) ? err : null;
        setStatus(conflicted.current ? "conflict" : "failed");
        throw err;
      }
    }
    setStatus("saved");
  }

  /** Saves what is waiting now. Rejects when it cannot. */
  function flush(): Promise<void> {
    clearTimeout(timer.current);
    const run = chain.current.then(saveWaiting);
    chain.current = run.catch(() => {});
    return run;
  }

  function change(next: EmailValue) {
    setValue(next);
    waiting.current = next;
    if (conflicted.current) return;
    setStatus("unsaved");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush().catch(() => {}), PAUSE_MS);
  }

  useEffect(() => () => clearTimeout(timer.current), []);

  return {
    value,
    status,
    change,
    flush,
    rev: () => rev.current,
    /** Before a switch between visual and HTML: the save after it keeps what was there. */
    async beforeConvert() {
      await flush();
      keep.current = "conversion";
    },
    /** Takes content the server already saved, such as a restored version. */
    replace(next: { rev: number; value: EmailValue }) {
      rev.current = next.rev;
      setValue(next.value);
      setStatus("saved");
    },
    setRev(next: number) {
      rev.current = next;
    },
  };
}
