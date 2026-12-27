import { RelayError, type ErrorCode } from "../../shared/errors";
import { badTemplateValue, type CodeTemplateInput, fillText, type MediaHeader, templateParts, type UtilityTemplateInput } from "../../shared/whatsapp-template";
import { GRAPH_URL, scrub } from "./graph";

const TIMEOUT_MS = 20_000;
const PAGE = 250;
// An account may hold 6,000 templates.
const MAX_PAGES = 30;

export type StoredTemplate = { id: string; name: string; language: string; category: string; status: string; reason: string | null; components: string };
export type TemplateValues = {
  name: string;
  language: string;
  variables: string[];
  header?: { text: string } | { mediaId: string };
  // One for each button that needs a value, in order.
  buttons?: string[];
  // A login code, sealed: only the send itself opens it.
  codeEnc?: string;
};
export type TemplateContent = {
  type: "template";
  name: string;
  language: string;
  // Meta's own shape, complete but for the header's file and the login code.
  components: object[];
  headerFile?: MediaHeader;
  filename?: string;
  code?: true;
  // What the customer reads.
  text: string;
};

// Only a campaign may send marketing: it alone checks that each person agreed to it.
export function templateRefusal(t: Pick<StoredTemplate, "status" | "category"> | undefined, { marketing = false } = {}): ErrorCode | null {
  if (!t) return "whatsapp_template_not_found";
  if (t.status !== "APPROVED") return "whatsapp_template_not_approved";
  return t.category === "MARKETING" && !marketing ? "whatsapp_template_marketing" : null;
}

export function buildTemplate(t: StoredTemplate, v: TemplateValues): TemplateContent {
  const mismatch = () => new RelayError("whatsapp_template_mismatch");
  const base = { type: "template" as const, name: t.name, language: t.language };
  const isCode = t.category === "AUTHENTICATION";
  if (isCode !== Boolean(v.codeEnc)) throw mismatch();
  if (isCode) {
    if (v.variables.length > 0 || v.header || v.buttons?.length) throw mismatch();
    return { ...base, components: [], code: true, text: "Login code ••••••" };
  }

  const parts = templateParts(t.components);
  const { header, bodyNames } = parts;
  const wanted = parts.buttons.flatMap((b, index) => (b.needs ? [{ index, needs: b.needs }] : []));
  const buttonValues = v.buttons ?? [];
  const headerText = v.header && "text" in v.header ? v.header.text : undefined;
  const headerMedia = v.header && "mediaId" in v.header;
  const headerNames = header?.kind === "text" ? header.names : [];
  const headerFile = header && header.kind !== "text" ? header.kind : undefined;
  if (
    parts.unsupported ||
    v.variables.length !== bodyNames.length ||
    buttonValues.length !== wanted.length ||
    Boolean(headerMedia) !== Boolean(headerFile) ||
    (headerText !== undefined ? 1 : 0) !== headerNames.length ||
    [...v.variables, ...buttonValues, ...(headerText === undefined ? [] : [headerText])].some(badTemplateValue)
  ) {
    throw mismatch();
  }
  const param = (name: string, text: string) => ({ type: "text", ...(/^\d+$/.test(name) ? {} : { parameter_name: name }), text });
  const components = [
    ...(headerText === undefined ? [] : [{ type: "header", parameters: [param(headerNames[0], headerText)] }]),
    ...(bodyNames.length ? [{ type: "body", parameters: bodyNames.map((n, i) => param(n, v.variables[i])) }] : []),
    ...wanted.map(({ index, needs }, i) => ({
      type: "button",
      sub_type: needs,
      index: String(index),
      parameters: [needs === "url" ? { type: "text", text: buttonValues[i] } : { type: "coupon_code", coupon_code: buttonValues[i] }],
    })),
  ];
  const text = [
    header?.kind === "text" ? fillText(header.text, header.names, headerText === undefined ? [] : [headerText]) : null,
    fillText(parts.body, bodyNames, v.variables),
    parts.footer,
  ];
  return { ...base, components, headerFile, text: text.filter(Boolean).join("\n\n") };
}

export function templateBody(c: TemplateContent, metaMediaId?: string, code?: string) {
  const file = c.headerFile && { type: c.headerFile, [c.headerFile]: { id: metaMediaId, filename: c.headerFile === "document" ? c.filename : undefined } };
  const codeText = [{ type: "text", text: code }];
  const components = [
    ...(file ? [{ type: "header", parameters: [file] }] : []),
    ...c.components,
    // Meta wants a login code twice: in its text and in its button.
    ...(c.code ? [{ type: "body", parameters: codeText }, { type: "button", sub_type: "url", index: "0", parameters: codeText }] : []),
  ];
  return { type: "template", template: { name: c.name, language: { code: c.language }, ...(components.length ? { components } : {}) } };
}

function utilityComponents(t: UtilityTemplateInput): object[] {
  const { header } = t;
  // Meta wants quick replies side by side.
  const buttons = [...t.buttons].sort((a, b) => Number(a.type !== "QUICK_REPLY") - Number(b.type !== "QUICK_REPLY"));
  return [
    ...(!header
      ? []
      : header.kind === "text"
        ? [{ type: "HEADER", format: "TEXT", text: header.text, ...(header.sample ? { example: { header_text: [header.sample] } } : {}) }]
        : [{ type: "HEADER", format: header.kind.toUpperCase(), example: { header_handle: [header.handle] } }]),
    { type: "BODY", text: t.body, ...(t.samples.length ? { example: { body_text: [t.samples] } } : {}) },
    ...(t.footer ? [{ type: "FOOTER", text: t.footer }] : []),
    ...(buttons.length
      ? [
          {
            type: "BUTTONS",
            buttons: buttons.map((b) =>
              b.type === "URL"
                ? { type: b.type, text: b.text, url: b.url, ...(b.sample ? { example: [b.sample] } : {}) }
                : b.type === "PHONE_NUMBER"
                  ? { type: b.type, text: b.text, phone_number: b.phone }
                  : b,
            ),
          },
        ]
      : []),
  ];
}

function codeComponents(t: CodeTemplateInput): object[] {
  const app = t.oneTap && { package_name: t.oneTap.packageName, signature_hash: t.oneTap.signatureHash };
  return [
    { type: "BODY", add_security_recommendation: t.securityLine },
    ...(t.expiresInMinutes ? [{ type: "FOOTER", code_expiration_minutes: t.expiresInMinutes }] : []),
    { type: "BUTTONS", buttons: [{ type: "OTP", ...(app ? { otp_type: "ONE_TAP", supported_apps: [app] } : { otp_type: "COPY_CODE" }) }] },
  ];
}

export const metaComponents = (t: UtilityTemplateInput | CodeTemplateInput) => (t.category !== "AUTHENTICATION" ? utilityComponents(t) : codeComponents(t));

type Account = { token: string; wabaId: string };
type Answer = { ok: true; body: any } | { ok: false; reason: string | null };

// reason is Meta's own explanation; null when Meta gave none.
async function call(token: string, url: string, init: RequestInit, fetchImpl: typeof fetch, timeout = TIMEOUT_MS): Promise<Answer> {
  let res: Response;
  try {
    res = await fetchImpl(url, { ...init, headers: { authorization: `Bearer ${token}`, ...init.headers }, signal: AbortSignal.timeout(timeout) });
  } catch {
    return { ok: false, reason: null };
  }
  const body: any = await res.json().catch(() => null);
  if (res.ok && body) return { ok: true, body };
  const said = body?.error?.error_user_msg ?? body?.error?.message;
  return { ok: false, reason: typeof said === "string" && said ? scrub(said, token) : null };
}

const text = (v: unknown) => (typeof v === "string" ? v : "");

// Null when Meta did not give the whole list.
export async function listTemplates({ token, wabaId }: Account, fetchImpl: typeof fetch = fetch): Promise<StoredTemplate[] | null> {
  const found: StoredTemplate[] = [];
  let after = "";
  for (let i = 0; i < MAX_PAGES; i++) {
    const query = new URLSearchParams({ fields: "id,name,language,category,status,rejected_reason,components", limit: String(PAGE), ...(after ? { after } : {}) });
    const page = await call(token, `${GRAPH_URL}/${wabaId}/message_templates?${query}`, {}, fetchImpl);
    if (!page.ok || !Array.isArray(page.body.data)) return null;
    for (const t of page.body.data) {
      if (!text(t?.id) || !text(t.name)) continue;
      const reason = text(t.rejected_reason);
      found.push({
        id: t.id, name: t.name, language: text(t.language), category: text(t.category).toUpperCase(), status: text(t.status).toUpperCase(),
        reason: reason && reason !== "NONE" ? reason : null, components: JSON.stringify(t.components ?? []),
      });
    }
    after = text(page.body.paging?.cursors?.after);
    if (!page.body.paging?.next || !after) return found;
  }
  return null;
}

export type CreateAnswer = { kind: "created"; id: string; status: string; category: string } | { kind: "refused"; reason: string | null };

export async function createTemplate(
  { token, wabaId }: Account,
  t: { name: string; language: string } & (UtilityTemplateInput | CodeTemplateInput),
  fetchImpl: typeof fetch = fetch,
): Promise<CreateAnswer> {
  const body = JSON.stringify({ name: t.name, language: t.language, category: t.category, components: metaComponents(t) });
  const made = await call(token, `${GRAPH_URL}/${wabaId}/message_templates`, { method: "POST", headers: { "content-type": "application/json" }, body }, fetchImpl);
  if (!made.ok) return { kind: "refused", reason: made.reason };
  if (!text(made.body.id)) return { kind: "refused", reason: null };
  return { kind: "created", id: made.body.id, status: text(made.body.status).toUpperCase() || "PENDING", category: text(made.body.category).toUpperCase() || t.category };
}

// The name goes along, because Meta deletes by ID only with it. The other languages stay.
export async function deleteTemplate({ token, wabaId }: Account, t: { id: string; name: string }, fetchImpl: typeof fetch = fetch): Promise<Answer> {
  return call(token, `${GRAPH_URL}/${wabaId}/message_templates?${new URLSearchParams({ hsm_id: t.id, name: t.name })}`, { method: "DELETE" }, fetchImpl);
}

// Meta reviews a file header by a sample, which it takes only through an upload that belongs to the token's Meta app.
export async function uploadSample(
  token: string,
  file: { body: ReadableStream; size: number; contentType: string },
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  const app = await call(token, `${GRAPH_URL}/app?fields=id`, {}, fetchImpl);
  if (!app.ok || !/^\d+$/.test(text(app.body.id))) return null;
  const query = new URLSearchParams({ file_name: "sample", file_length: String(file.size), file_type: file.contentType });
  const session = await call(token, `${GRAPH_URL}/${app.body.id}/uploads?${query}`, { method: "POST" }, fetchImpl);
  if (!session.ok || !text(session.body.id).startsWith("upload:")) return null;
  const sized = new FixedLengthStream(file.size);
  // Meta may answer before it has read everything; its answer is what counts.
  file.body.pipeTo(sized.writable).catch(() => {});
  const done = await call(
    token,
    `${GRAPH_URL}/${session.body.id}`,
    { method: "POST", headers: { authorization: `OAuth ${token}`, file_offset: "0" }, body: sized.readable },
    fetchImpl,
    60_000,
  );
  return done.ok && text(done.body.h) ? done.body.h : null;
}
