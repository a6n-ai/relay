import { describe, expect, it, vi } from "vitest";
import { sendWhatsApp, type OutboundWhatsApp } from "../src/core/whatsapp/meta";

const TOKEN = "EAAG-secret-token";
const cfg = { token: TOKEN, phoneNumberId: "106540352242922" };
const text: OutboundWhatsApp = {
  messageId: "wam_abc",
  to: "+6581234567",
  content: { type: "text", body: "On its way!" },
};

const reply = (status: number, body: unknown) =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
  );
const metaError = (code: number, message: string) => ({ error: { message, type: "OAuthException", code } });
const accepted = { messaging_product: "whatsapp", messages: [{ id: "wamid.HBgL" }] };

function sent(fetchImpl: ReturnType<typeof reply>) {
  const [url, init] = fetchImpl.mock.calls[0];
  return { url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) };
}

describe("sendWhatsApp request", () => {
  it("sends text to a phone number, tagged with the Relay message ID", async () => {
    const fetchImpl = reply(200, accepted);
    expect(await sendWhatsApp(cfg, text, fetchImpl)).toEqual({ kind: "accepted", metaMessageId: "wamid.HBgL" });
    const req = sent(fetchImpl);
    expect(req.url).toBe("https://graph.facebook.com/v27.0/106540352242922/messages");
    expect(req.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(req.body).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "+6581234567",
      biz_opaque_callback_data: "wam_abc",
      type: "text",
      text: { body: "On its way!", preview_url: false },
    });
  });

  it("addresses a customer without a phone number by BSUID", async () => {
    const fetchImpl = reply(200, accepted);
    await sendWhatsApp(cfg, { messageId: "wam_abc", recipient: "SG.13491208655302741918", content: text.content }, fetchImpl);
    const { body } = sent(fetchImpl);
    expect(body.recipient).toBe("SG.13491208655302741918");
    expect(body).not.toHaveProperty("to");
  });

  it("sends a template with its body variables in order", async () => {
    const fetchImpl = reply(200, accepted);
    await sendWhatsApp(
      cfg,
      { ...text, content: { type: "template", name: "order_shipped", language: "en", variables: ["1042", "Friday"] } },
      fetchImpl,
    );
    expect(sent(fetchImpl).body.template).toEqual({
      name: "order_shipped",
      language: { code: "en" },
      components: [{ type: "body", parameters: [{ type: "text", text: "1042" }, { type: "text", text: "Friday" }] }],
    });
  });

  it("leaves components out of a template without variables", async () => {
    const fetchImpl = reply(200, accepted);
    await sendWhatsApp(cfg, { ...text, content: { type: "template", name: "hello_world", language: "en_US", variables: [] } }, fetchImpl);
    expect(sent(fetchImpl).body.template).toEqual({ name: "hello_world", language: { code: "en_US" } });
  });
});

describe("sendWhatsApp outcome", () => {
  it.each([4, 80007, 130429, 131016, 131056, 131057])("retries Meta code %i, a temporary refusal", async (code) => {
    const outcome = await sendWhatsApp(cfg, text, reply(400, metaError(code, "try later")));
    expect(outcome).toEqual({ kind: "retry", error: `Meta error ${code}: try later` });
  });

  it("retries a bare 429", async () => {
    expect((await sendWhatsApp(cfg, text, reply(429, "slow down"))).kind).toBe("retry");
  });

  it.each([100, 190, 131026, 131047, 131048])("rejects on Meta code %i", async (code) => {
    expect(await sendWhatsApp(cfg, text, reply(400, metaError(code, "no")))).toEqual({
      kind: "rejected",
      error: `Meta error ${code}: no`,
    });
  });

  // Meta may have taken the message in every one of these, so a resend could reach the customer twice.
  it.each([
    ["a 500 with an unlisted code", () => reply(500, metaError(131000, "Something went wrong"))],
    ["a 502 page", () => reply(502, "<html>bad gateway</html>")],
    ["a 200 that is not JSON", () => reply(200, "<html>")],
    ["a 200 without a message ID", () => reply(200, { messages: [] })],
    ["a lost connection", () => vi.fn(async () => Promise.reject(new TypeError("network connection lost")))],
    ["a timeout", () => vi.fn(async () => Promise.reject(new DOMException("timed out", "TimeoutError")))],
  ])("reports %s as unknown", async (_name, make) => {
    expect((await sendWhatsApp(cfg, text, make() as unknown as typeof fetch)).kind).toBe("unknown");
  });

  it("never puts the token or the phone number in an error", async () => {
    const leaky = metaError(100, `Bad token ${TOKEN} for +6581234567 and 6581234567`);
    const lost = vi.fn(async () => Promise.reject(new TypeError(`failed with ${TOKEN}`)));
    for (const impl of [reply(400, leaky), lost as unknown as typeof fetch]) {
      const outcome = JSON.stringify(await sendWhatsApp(cfg, text, impl));
      expect(outcome).not.toContain(TOKEN);
      expect(outcome).not.toContain("6581234567");
    }
  });
});
