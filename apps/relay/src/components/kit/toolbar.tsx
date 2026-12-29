import { TextInput } from "@astryxdesign/core/TextInput";
import SearchIcon from "lucide-react/icons/search";
import { useEffect, useRef } from "react";
import { isTypingTarget } from "../lib/keys";

// The Astryx input behind the old search field. "/" still jumps to it.
export function SearchInput({ value, onChange, placeholder = "Search" }: { value: string; onChange: (value: string) => void; placeholder?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(document.activeElement as HTMLElement | null)) return;
      e.preventDefault();
      ref.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return <TextInput ref={ref} size="sm" type="search" label={placeholder} isLabelHidden placeholder={placeholder} value={value} onChange={(v) => onChange(v)} startIcon={<SearchIcon className="size-4" />} width="100%" />;
}
