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

export type MailLayout = "split" | "full";

const LAYOUT_KEY = "relay-mail-layout";

// Split keeps the open conversation beside the list; full gives the list the whole page and opens a conversation on a page of its own, as small screens already do.
export function useMailLayout(): [MailLayout, (layout: MailLayout) => void] {
  const [layout, setLayout] = useState<MailLayout>("split");
  useEffect(() => {
    try {
      setLayout(localStorage.getItem(LAYOUT_KEY) === "full" ? "full" : "split");
    } catch {}
  }, []);
  const choose = (next: MailLayout) => {
    setLayout(next);
    try {
      localStorage.setItem(LAYOUT_KEY, next);
    } catch {}
  };
  return [layout, choose];
}
