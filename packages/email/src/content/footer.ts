// Every marketing email carries the sender's postal address and a way out (CASL, CAN-SPAM). This adds whichever an
// email lacks, as merge fields, so each recipient still gets their own link.
const has = (body: string, field: string) => new RegExp(`\\{\\{\\s*${field}\\s*\\}\\}`).test(body);

const STYLE = "padding-top:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:1.6;color:#6e6558";

function footHtml(html: string): string {
  if (!html.trim()) return html;
  const lines = [
    has(html, "postal_address") ? "" : "{{postal_address}}",
    has(html, "unsubscribe_url") ? "" : '<a href="{{unsubscribe_url}}" style="color:#6e6558;text-decoration:underline">Unsubscribe</a>',
  ].filter(Boolean);
  if (lines.length === 0) return html;
  const block = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:32px;border-top:1px solid #e5e5e5"><tr><td align="center" style="${STYLE}">${lines.join("<br/>")}</td></tr></table>`;
  // A full document takes it inside <body>: after </html> some clients drop it.
  const end = html.toLowerCase().lastIndexOf("</body>");
  return end < 0 ? `${html}\n${block}` : `${html.slice(0, end)}${block}${html.slice(end)}`;
}

function footText(text: string): string {
  if (!text.trim()) return text;
  const lines = [has(text, "postal_address") ? "" : "{{postal_address}}", has(text, "unsubscribe_url") ? "" : "Unsubscribe: {{unsubscribe_url}}"].filter(Boolean);
  return lines.length === 0 ? text : `${text}\n\n--\n${lines.join("\n")}`;
}

export function withFooter(parts: { html: string; text: string }): { html: string; text: string } {
  return { html: footHtml(parts.html), text: footText(parts.text) };
}
