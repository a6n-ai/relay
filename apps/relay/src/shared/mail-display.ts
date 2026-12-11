const RICH_HTML_RE = /<(?:table|img)\b/i;

export function hasRichHtmlLayout(html: string): boolean {
  return RICH_HTML_RE.test(html);
}

export function shouldRenderAsBubble(input: {
  htmlSafe: string | null;
  text: string | null;
  blockedRemote?: number;
}): boolean {
  if (!input.text || !input.text.trim()) return false;
  if (input.htmlSafe === null) return true;
  if ((input.blockedRemote ?? 0) > 0) return false;
  return !hasRichHtmlLayout(input.htmlSafe);
}

const SINGLE_LINE_WROTE = /^On .+ wrote:\s*$/i;
const TWO_LINE_START = /^On .+/i;
const TWO_LINE_END = /^.*wrote:\s*$/i;
const OUTLOOK_DIVIDER = /^-{2,}\s*Original Message\s*-{2,}\s*$/i;
const UNDERSCORE_DIVIDER = /^_{10,}\s*$/;
const HEADER_FROM = /^From:\s+\S/i;
const HEADER_NEXT = /^(?:Sent|Date|To|Subject):\s+\S/i;

function isQuoteOnlyRest(lines: string[], from: number): boolean {
  let seenQuote = false;
  for (let i = from; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith(">")) {
      seenQuote = true;
      continue;
    }
    if (SINGLE_LINE_WROTE.test(trimmed)) continue;
    if (
      TWO_LINE_START.test(trimmed) &&
      i + 1 < lines.length &&
      TWO_LINE_END.test(lines[i + 1]!.trim())
    ) {
      i++;
      continue;
    }
    return false;
  }
  return seenQuote;
}

function findQuoteSplitIndex(lines: string[]): number | null {
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (!trimmed) continue;

    if (OUTLOOK_DIVIDER.test(trimmed)) return i;
    if (UNDERSCORE_DIVIDER.test(trimmed) && i + 1 < lines.length && HEADER_FROM.test(lines[i + 1]!.trim())) {
      return i;
    }
    if (HEADER_FROM.test(trimmed)) {
      const lookahead = lines.slice(i + 1, i + 5).filter((l) => HEADER_NEXT.test(l.trim())).length;
      if (lookahead >= 2) return i;
    }
    if (SINGLE_LINE_WROTE.test(trimmed) && isQuoteOnlyRest(lines, i + 1)) {
      return i;
    }
    if (
      TWO_LINE_START.test(trimmed) &&
      i + 1 < lines.length &&
      TWO_LINE_END.test(lines[i + 1]!.trim()) &&
      isQuoteOnlyRest(lines, i + 2)
    ) {
      return i;
    }
    if (trimmed.startsWith(">") && isQuoteOnlyRest(lines, i)) {
      return i;
    }
  }
  return null;
}

export function splitQuotedText(text: string): { body: string; quoted: string | null } {
  const normalized = text.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const splitAt = findQuoteSplitIndex(lines);
  if (splitAt === null) return { body: text, quoted: null };
  const body = lines.slice(0, splitAt).join("\n").trimEnd();
  if (!body.trim()) return { body: text, quoted: null };
  const quoted = lines.slice(splitAt).join("\n").trim();
  if (!quoted) return { body: text, quoted: null };
  return { body, quoted };
}

export function snippetFromText(text: string | null, fallback = ""): string {
  if (!text) return fallback;
  const { body } = splitQuotedText(text);
  const clean = body.replace(/\s+/g, " ").trim();
  if (!clean) return text.replace(/\s+/g, " ").trim().slice(0, 140) || fallback;
  return clean.length > 140 ? `${clean.slice(0, 139)}…` : clean;
}
