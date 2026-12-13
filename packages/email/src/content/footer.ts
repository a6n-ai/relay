// Every marketing email carries the sender's postal address and a way out (CASL, CAN-SPAM). This adds whichever an
// email lacks, as merge fields, so each recipient still gets their own link.
const has = (body: string, field: string) => new RegExp(`\\{\\{\\s*${field}\\s*\\}\\}`).test(body);

// Tight on purpose: an email template usually ends with padding of its own.
const STYLE = "padding:12px 0 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:1.6;color:#6e6558";

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const reason = (sender: string) => `You're receiving this because you subscribed to updates from ${sender}.`;
const addressLine = (sender: string) => (sender ? `${sender} · {{postal_address}}` : "{{postal_address}}");

// `{{footer}}` marks where the footer goes, so it takes that spot's font and colours. Unmarked, it goes at the end.
const MARK = /\{\{\s*footer\s*\}\}/g;

function footHtml(html: string, name: string): string {
  if (!html.trim()) return html;
  const sender = escapeHtml(name);
  const marked = html.search(MARK) >= 0;
  const lines = [
    sender && !has(html, "unsubscribe_url") ? reason(sender) : "",
    has(html, "postal_address") ? "" : addressLine(sender),
    has(html, "unsubscribe_url") ? "" : `<a href="{{unsubscribe_url}}" style="color:${marked ? "inherit" : "#6e6558"};text-decoration:underline">Unsubscribe</a>`,
  ]
    .filter(Boolean)
    .join("<br/>");
  if (marked) return html.replace(MARK, () => lines);
  if (!lines) return html;
  const block = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;border-top:1px solid #e5e5e5"><tr><td align="center" style="${STYLE}">${lines}</td></tr></table>`;
  // A full document takes it inside <body>: after </html> some clients drop it.
  const end = html.toLowerCase().lastIndexOf("</body>");
  return end < 0 ? `${html}\n${block}` : `${html.slice(0, end)}${block}${html.slice(end)}`;
}

function footText(text: string, sender: string): string {
  if (!text.trim()) return text;
  const lines = [
    sender && !has(text, "unsubscribe_url") ? reason(sender) : "",
    has(text, "postal_address") ? "" : addressLine(sender),
    has(text, "unsubscribe_url") ? "" : "Unsubscribe: {{unsubscribe_url}}",
  ]
    .filter(Boolean)
    .join("\n");
  if (text.search(MARK) >= 0) return text.replace(MARK, () => lines);
  return lines ? `${text}\n\n--\n${lines}` : text;
}

export function withFooter(parts: { html: string; text: string }, sender?: string | null): { html: string; text: string } {
  return { html: footHtml(parts.html, sender ?? ""), text: footText(parts.text, sender ?? "") };
}
