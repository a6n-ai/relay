import { useNavigate } from "@tanstack/react-router";
import { CommandPalette, CommandPaletteInput } from "@astryxdesign/core/CommandPalette";
import { type SearchableItem } from "@astryxdesign/core/Typeahead";
import { Button } from "@astryxdesign/core/Button";
import { Kbd } from "@astryxdesign/core/Kbd";
import { useSideNavCollapse } from "@astryxdesign/core/SideNav";
import { localStore } from "@foundry/ui/safe-storage";
import SearchIcon from "lucide-react/icons/search";
import { useEffect, useMemo, useState } from "react";
import { isTypingTarget } from "../lib/keys";
import { usePageOf } from "./page-data";
import { type FindEntry, findEntries, pushRecent, readRecent } from "./find";
import { withNew } from "./scope";
import { type Shell } from "../../shared/views";

const RECENT_KEY = "relay-find-recent";
const GROUPS: FindEntry["group"][] = ["Pages", "Apps", "Actions"];

export function FindPalette({ shell }: { shell: Shell }) {
  const [open, setOpen] = useState(false);
  // Null until first opened, so pages do not carry a hidden search box.
  const [recent, setRecent] = useState<string[] | null>(null);
  const navigate = useNavigate();
  const pageOf = usePageOf();
  const { isCollapsed } = useSideNavCollapse();
  const entries = useMemo(() => findEntries(shell, pageOf), [shell, pageOf]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing) return;
      const cmdK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k";
      const bareF = e.key.toLowerCase() === "f" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
      if (!cmdK && !bareF) return;
      if (isTypingTarget(document.activeElement as HTMLElement | null)) return;
      e.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setRecent(readRecent(localStore.getJson<unknown>(RECENT_KEY, [])));
    }
  }, [open]);

  const pick = (entry: FindEntry) => {
    localStore.setJson(RECENT_KEY, pushRecent(readRecent(localStore.getJson<unknown>(RECENT_KEY, [])), entry.id));
    setOpen(false);
    void navigate({ to: entry.to, params: entry.params, search: entry.id.startsWith("new:") ? (prev) => withNew(prev, entry.search?.new ? 1 : undefined) : entry.search });
  };

  // Empty query shows recent picks first, then every group; typing searches every entry once.
  const source = useMemo(() => {
    const item = (e: FindEntry, group: string, id = e.id): SearchableItem => ({ id, label: e.label, auxiliaryData: { group } });
    const all = GROUPS.flatMap((group) => entries.filter((e) => e.group === group).map((e) => item(e, group)));
    const recents = (recent ?? []).flatMap((id) => entries.find((e) => e.id === id) ?? []).map((e) => item(e, "Recent", `recent:${e.id}`));
    return {
      bootstrap: () => [...recents, ...all],
      search: (q: string) => all.filter((i) => i.label.toLowerCase().includes(q.trim().toLowerCase())),
    };
  }, [entries, recent]);

  const choose = (value: string) => {
    const entry = entries.find((e) => e.id === value.replace(/^recent:/, ""));
    if (entry) pick(entry);
  };

  return (
    <>
      <Button label="Find" variant="secondary" width={isCollapsed ? undefined : "100%"} isIconOnly={isCollapsed} icon={<SearchIcon className="size-4" />} endContent={isCollapsed ? undefined : <Kbd keys="F" />} onClick={() => setOpen(true)} />
      {recent ? <CommandPalette isOpen={open} onOpenChange={setOpen} label="Find" searchSource={source} value="" onValueChange={choose} emptySearchText="No results." input={<CommandPaletteInput label="Find" placeholder="Find…" />} /> : null}
    </>
  );
}
