import { useEffect, useState } from "react";

export type MailViewMode = "text" | "mail";

const KEY = "relay-mail-view";

export const parseMailView = (raw: string | null): MailViewMode => (raw === "mail" ? "mail" : "text");

// Starts as "text" on the server and on first render so hydration matches; the saved choice is read right after.
export function useMailView(): [MailViewMode, (mode: MailViewMode) => void] {
  const [mode, setMode] = useState<MailViewMode>("text");
  useEffect(() => {
    try {
      setMode(parseMailView(localStorage.getItem(KEY)));
    } catch {}
  }, []);
  const choose = (next: MailViewMode) => {
    setMode(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {}
  };
  return [mode, choose];
}
