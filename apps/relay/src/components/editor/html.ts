// The tags and attributes the editor reads and writes. Anything else in a saved email (tables, styles, images) the editor would silently drop, so such content stays HTML.
const TAGS = new Set(["p", "br", "strong", "b", "em", "i", "s", "u", "a", "ul", "ol", "li", "blockquote", "h1", "h2", "h3", "code", "pre", "hr"]);
const LINK_ATTRS = new Set(["href", "target", "rel"]);

export function canEditVisually(html: string): boolean {
  if (html.includes("<!--")) return false;
  for (const [, closing, name, attrs] of html.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g)) {
    const tag = name!.toLowerCase();
    if (!TAGS.has(tag)) return false;
    if (closing) continue;
    for (const [, attr] of (attrs ?? "").matchAll(/([^\s=/"']+)\s*(?:=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/g)) {
      if (tag !== "a" || !LINK_ATTRS.has(attr!.toLowerCase())) return false;
    }
  }
  return true;
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };

// The plain-text part of what the editor writes: paragraphs, list dashes, quoted lines, and where each link goes.
export function htmlToPlain(html: string): string {
  const text = html
    .replace(/<a\b[^>]*?href\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => {
      const shown = label.replace(/<[^>]+>/g, "");
      return shown.trim() === href ? shown : `${shown} (${href})`;
    })
    .replace(/<blockquote>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) =>
      inner
        .replace(/<\/p>\s*<p>/gi, "\n")
        .replace(/<\/?p>/gi, "")
        .split("\n")
        .map((line: string) => `> ${line}`)
        .join("\n") + "\n\n",
    )
    .replace(/<li>\s*<p>/gi, "<li>")
    .replace(/<\/p>\s*<\/li>/gi, "</li>")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li>/gi, "- ")
    .replace(/<\/li>/gi, "\n")
    .replace(/<\/(p|h[1-3]|pre|ul|ol)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (e) => ENTITIES[e] ?? e);
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

// Visual editing rewrites the HTML and the plain-text part from what it shows, so it opens only where that loses nothing.
export function startsVisual(html: string, text: string): boolean {
  if (!canEditVisually(html)) return false;
  return text.trim() === "" || text.trim() === htmlToPlain(html);
}
