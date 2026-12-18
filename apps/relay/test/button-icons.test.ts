import { describe, expect, it } from "vitest";

const sources = import.meta.glob("../src/**/*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

// The admin Button wraps its children in one non-flex span, so an icon placed beside the label stacks above or below it.
// Icons belong in `prefix` / `suffix`.
function openingEnd(s: string, from: number) {
  let depth = 0;
  for (let i = from; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}") depth--;
    else if (s[i] === ">" && depth === 0) return i;
  }
  return -1;
}

function offenders() {
  const bad: string[] = [];
  for (const [path, s] of Object.entries(sources)) {
    if (!s.includes("@foundry/ui/admin/button")) continue;
    const names = new Set([...s.matchAll(/import\s+(\w+)\s+from\s+"lucide-react\/icons\//g)].map((m) => m[1]));
    for (const m of s.matchAll(/import\s*\{([^}]*)\}\s*from\s*"lucide-react"/g)) {
      for (const n of m[1].split(",")) if (n.trim()) names.add(n.trim().split(" as ").pop()!);
    }
    if (names.size === 0) continue;
    const group = [...names].join("|");
    const icon = new RegExp(`<(?:${group})\\b`);
    const bare = new RegExp(`<(?:${group})\\b[^>]*/>`, "g");
    const check = (inner: string, at: number) => {
      // An icon alone is fine (icon-only buttons); an icon next to a label is not.
      if (icon.test(inner) && inner.replace(bare, "").trim() !== "") bad.push(`${path.replace("../src/", "")}:${s.slice(0, at).split("\n").length}`);
    };
    for (const m of s.matchAll(/<(Button|ButtonLink)\b/g)) {
      const end = openingEnd(s, m.index! + m[0].length);
      if (end < 0 || s[end - 1] === "/") continue;
      const close = s.indexOf(`</${m[1]}>`, end);
      check(s.slice(end + 1, close), m.index!);
    }
    for (const m of s.matchAll(/<(\w*Trigger)\b/g)) {
      const end = openingEnd(s, m.index! + m[0].length);
      if (end < 0 || !s.slice(m.index!, end).includes("render={<Button") && !/render=\{\s*<Button/.test(s.slice(m.index!, end))) continue;
      const close = s.indexOf(`</${m[1]}>`, end);
      check(s.slice(end + 1, close), m.index!);
    }
  }
  return bad;
}

describe("admin Button icons", () => {
  it("never sit beside the label as children", () => {
    expect(offenders()).toEqual([]);
  });
});
