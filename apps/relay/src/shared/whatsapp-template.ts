// What a WhatsApp template holds and needs. Meta's own component list is the source, so every field may be missing.
type Json = Record<string, any>;

export type TemplateCategory = "UTILITY" | "AUTHENTICATION" | "MARKETING";
export const MEDIA_HEADERS = ["image", "video", "document"] as const;
export type MediaHeader = (typeof MEDIA_HEADERS)[number];
export type TemplateParts = {
  header: { kind: "text"; text: string; names: string[] } | { kind: MediaHeader } | null;
  body: string;
  bodyNames: string[];
  footer: string | null;
  // needs: the value a sender gives for this button.
  buttons: { text: string; kind: string; url: string | null; needs: "url" | "copy_code" | null }[];
  // A header Relay cannot fill in, such as a location.
  unsupported: boolean;
};

export const TEMPLATE_LIMITS = { header: 60, body: 1024, footer: 60, button: 40, buttons: 10, urls: 2, phones: 1, url: 2000, code: 15 } as const;

export const TEMPLATE_LANGUAGES = [
  ["en", "English"], ["en_US", "English (US)"], ["en_GB", "English (UK)"], ["zh_CN", "Chinese (Simplified)"], ["zh_HK", "Chinese (Hong Kong)"],
  ["zh_TW", "Chinese (Taiwan)"], ["ms", "Malay"], ["ta", "Tamil"], ["hi", "Hindi"], ["bn", "Bengali"], ["gu", "Gujarati"], ["kn", "Kannada"],
  ["ml", "Malayalam"], ["mr", "Marathi"], ["pa", "Punjabi"], ["te", "Telugu"], ["ur", "Urdu"], ["id", "Indonesian"], ["th", "Thai"],
  ["vi", "Vietnamese"], ["fil", "Filipino"], ["ja", "Japanese"], ["ko", "Korean"], ["ar", "Arabic"], ["fr", "French"], ["de", "German"],
  ["es", "Spanish"], ["pt_BR", "Portuguese (Brazil)"],
] as const;
export const languageName = (code: string) => TEMPLATE_LANGUAGES.find(([c]) => c === code)?.[1] ?? code;

const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;

// Numbered values go in number order, named ones in the order they appear.
export function placeholders(text: string): string[] {
  const names = [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]))];
  return names.every((n) => /^\d+$/.test(n)) ? names.sort((a, b) => Number(a) - Number(b)) : names;
}

// An empty value leaves its placeholder in view.
export function fillText(text: string, names: string[], values: string[]): string {
  return text.replace(PLACEHOLDER, (all, name: string) => values[names.indexOf(name)] || all);
}

const MEDIA = new Map<string, MediaHeader>([["IMAGE", "image"], ["VIDEO", "video"], ["DOCUMENT", "document"]]);
const str = (v: unknown) => (typeof v === "string" ? v : "");

export function templateParts(components: string): TemplateParts {
  let list: Json[] = [];
  try {
    const parsed: unknown = JSON.parse(components);
    if (Array.isArray(parsed)) list = parsed.filter((c) => c && typeof c === "object");
  } catch {
    // Shown as an empty template.
  }
  const find = (type: string) => list.find((c) => str(c.type).toUpperCase() === type);
  const head = find("HEADER");
  const format = str(head?.format).toUpperCase();
  const media = MEDIA.get(format);
  const header = !head ? null : media ? { kind: media } : format === "TEXT" ? { kind: "text" as const, text: str(head.text), names: placeholders(str(head.text)) } : null;
  const body = str(find("BODY")?.text);
  const buttons: unknown = find("BUTTONS")?.buttons;
  return {
    header,
    body,
    bodyNames: placeholders(body),
    footer: str(find("FOOTER")?.text) || null,
    buttons: (Array.isArray(buttons) ? buttons : []).map((b: Json) => {
      const kind = str(b?.type).toUpperCase();
      const url = str(b?.url) || null;
      return { text: str(b?.text), kind, url, needs: kind === "COPY_CODE" ? "copy_code" : kind === "URL" && url && placeholders(url).length > 0 ? "url" : null };
    }),
    unsupported: Boolean(head) && !header,
  };
}

// WhatsApp refuses these inside a value.
export const badTemplateValue = (value: string) => value.trim() === "" || /[\n\t]| {5,}/.test(value);

const STATUS_LABEL: Record<string, string> = {
  APPROVED: "Approved",
  PENDING: "In review",
  IN_APPEAL: "In review",
  REJECTED: "Rejected",
  PAUSED: "Paused",
  DISABLED: "Disabled",
};
export const templateStatusLabel = (status: string) => STATUS_LABEL[status] ?? "Unavailable";

const REASONS: Record<string, string> = {
  ABUSIVE_CONTENT: "Meta says the text breaks its rules.",
  INCORRECT_CATEGORY: "Meta says the category does not fit the text.",
  INVALID_FORMAT: "Meta says the format is wrong. Check the variables and their samples.",
  PROMOTIONAL: "Meta says the text is promotional.",
  SCAM: "Meta says the text looks like a scam.",
  TAG_CONTENT_MISMATCH: "Meta says the language or category does not match the text.",
};

type TemplateState = { status: string; category: string; reason: string | null };

// Why this template cannot be sent; null when it can.
export function templateNote({ status, category, reason }: TemplateState): string | null {
  if (status === "REJECTED") return REASONS[reason ?? ""] ?? "Meta rejected this template.";
  if (status === "PAUSED") return "Meta paused it because customers blocked or reported it.";
  if (status === "DISABLED") return "Meta disabled it because customers kept blocking or reporting it.";
  if (category === "MARKETING") return "Marketing templates cannot be sent from Relay yet.";
  return status === "APPROVED" ? null : status === "PENDING" || status === "IN_APPEAL" ? "Meta usually answers within a day." : "Meta does not allow this template now.";
}

export type TemplateButtonInput =
  | { type: "QUICK_REPLY"; text: string }
  | { type: "URL"; text: string; url: string; sample?: string }
  | { type: "PHONE_NUMBER"; text: string; phone: string };
export type UtilityTemplateInput = {
  category: "UTILITY";
  header: { kind: "text"; text: string; sample?: string } | { kind: MediaHeader; handle: string } | null;
  body: string;
  samples: string[];
  footer?: string;
  buttons: TemplateButtonInput[];
};
export type CodeTemplateInput = {
  category: "AUTHENTICATION";
  securityLine: boolean;
  expiresInMinutes?: number;
  // Fills the code in for the customer in this Android app; without it they copy the code.
  oneTap?: { packageName: string; signatureHash: string };
};

const numbered = (names: string[]) => names.every((n, i) => n === String(i + 1));

// Problems Meta would answer with a rejection a day later.
export function templateProblem(t: UtilityTemplateInput): string | null {
  const names = placeholders(t.body);
  if (!t.body.trim()) return "Write the message.";
  if (!numbered(names)) return "Number the variables in the message from {{1}} up, without gaps.";
  if (/^\s*\{\{[^}]*\}\}|\{\{[^}]*\}\}\s*$/.test(t.body)) return "The message cannot start or end with a variable.";
  if (names.some((_, i) => badTemplateValue(t.samples[i] ?? ""))) return "Give a sample for every variable in the message.";
  if (t.header?.kind === "text") {
    const inHeader = placeholders(t.header.text);
    if (!t.header.text.trim()) return "Write the header or remove it.";
    if (inHeader.length > 1 || !numbered(inHeader)) return "The header can hold one variable, {{1}}.";
    if (inHeader.length === 1 && badTemplateValue(t.header.sample ?? "")) return "Give a sample for the header variable.";
  } else if (t.header && !t.header.handle) return "Add a sample file for the header.";
  if (placeholders(t.footer ?? "").length > 0) return "The footer cannot hold variables.";
  for (const b of t.buttons) {
    if (!b.text.trim()) return "Name every button.";
    if (b.type !== "URL") continue;
    const inUrl = placeholders(b.url);
    if (!/^https?:\/\/[^\s{]+/.test(b.url)) return "Button links start with https://.";
    if (inUrl.length > 0 && (inUrl.length > 1 || !b.url.endsWith("{{1}}"))) return "A button link can hold one variable, {{1}}, at its end.";
    if (inUrl.length === 1 && badTemplateValue(b.sample ?? "")) return "Give a sample for the button link.";
  }
  const count = (type: TemplateButtonInput["type"]) => t.buttons.filter((b) => b.type === type).length;
  if (count("URL") > TEMPLATE_LIMITS.urls) return "A template can have 2 link buttons.";
  if (count("PHONE_NUMBER") > TEMPLATE_LIMITS.phones) return "A template can have 1 call button.";
  return null;
}
