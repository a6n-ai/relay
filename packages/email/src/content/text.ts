import { parseDocument } from "htmlparser2";
import { isTag, isText, type AnyNode } from "domhandler";
import { decodeHTML } from "entities";

// Never part of what a reader sees: document head, CSS, scripts. Comments
// (including MSO conditional blocks) are skipped by only collecting text nodes.
const SKIP = new Set(["head", "title", "style", "script"]);

const BLOCK = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "blockquote", "table", "pre", "hr", "section", "article", "header", "footer"]);

/**
 * The plain-text part: visible text only, entities decoded. Whitespace collapses to single spaces
 * unless `layout` is set, which keeps paragraph and line breaks, "- " list items and "text (url)" links.
 */
export function htmlToText(html: string, { layout = false }: { layout?: boolean } = {}): string {
  const parts: string[] = [];
  const walk = (nodes: AnyNode[]) => {
    for (const node of nodes) {
      if (isText(node)) {
        const text = decodeHTML(node.data);
        parts.push(layout ? text.replace(/\s+/g, " ") : text);
        continue;
      }
      if (!isTag(node)) continue;
      const name = node.name.toLowerCase();
      if (SKIP.has(name)) continue;
      if (layout) {
        if (name === "br" || name === "tr") parts.push("\n");
        else if (name === "li") parts.push("\n- ");
        else if (name === "td" || name === "th") parts.push(" ");
        else if (BLOCK.has(name)) parts.push("\n\n");
      }
      walk(node.children);
      if (!layout) parts.push(" "); // element boundaries separate words (<p>a</p><p>b</p> → "a b")
      else if (name === "a") {
        const href = node.attribs.href?.trim() ?? "";
        if (/^https?:\/\//i.test(href) && !parts.join("").slice(-200).includes(href)) parts.push(` (${href})`);
      } else if (BLOCK.has(name)) parts.push("\n\n");
    }
  };
  walk(parseDocument(html, { decodeEntities: false }).children);
  const text = parts.join("").replace(/[​-‍͏﻿]/g, "");
  if (!layout) return text.replace(/\s+/g, " ").trim();
  return text
    .split("\n")
    .map((l) => l.replace(/[ \t\f\v\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
