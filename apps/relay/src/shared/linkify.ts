export type TextSegment =
  | { kind: "text"; text: string }
  | { kind: "link"; text: string; href: string };

const URL_RE = /https?:\/\/[^\s<>"'\u0000-\u001f\u007f]+/gi;
const TRAILING_PUNCT = /[.,;:!?'"]/;
const PAIRS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

function trimTrailing(raw: string): string {
  let end = raw.length;
  while (end > 0) {
    const ch = raw[end - 1]!;
    if (TRAILING_PUNCT.test(ch)) {
      end--;
      continue;
    }
    const open = PAIRS[ch];
    if (open) {
      const slice = raw.slice(0, end);
      let balance = 0;
      for (const c of slice) {
        if (c === open) balance++;
        else if (c === ch) balance--;
      }
      if (balance < 0) {
        end--;
        continue;
      }
    }
    break;
  }
  return raw.slice(0, end);
}

function validHttpUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function linkifyText(input: string): TextSegment[] {
  if (!input) return [];
  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const match of input.matchAll(URL_RE)) {
    const index = match.index ?? 0;
    const candidate = trimTrailing(match[0]);
    const href = candidate ? validHttpUrl(candidate) : null;
    if (!href) continue;
    if (index > cursor) segments.push({ kind: "text", text: input.slice(cursor, index) });
    segments.push({ kind: "link", text: candidate, href });
    cursor = index + candidate.length;
  }
  if (cursor < input.length) segments.push({ kind: "text", text: input.slice(cursor) });
  return segments;
}
