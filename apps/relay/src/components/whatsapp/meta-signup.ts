import { useEffect, useRef, useState } from "react";

type Login = { authResponse?: { code?: string } | null };
type Sdk = {
  init(options: object): void;
  login(done: (response: Login) => void, options: object): void;
};
declare global {
  interface Window {
    FB?: Sdk;
  }
}

export type SignupResult = { code: string; wabaId?: string; phoneNumberId?: string };
type Session = { wabaId?: string; phoneNumberId?: string };

const SDK_URL = "https://connect.facebook.net/en_US/sdk.js";
// Meta's window names the account in a message that can arrive just after the code.
const SESSION_WAIT_MS = 2_000;

let sdk: Promise<Sdk> | undefined;
function loadSdk(metaAppId: string): Promise<Sdk> {
  sdk ??= new Promise<Sdk>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.onload = () => {
      if (!window.FB) return reject(new Error("no sdk"));
      window.FB.init({ appId: metaAppId, autoLogAppEvents: false, xfbml: false, version: "v27.0" });
      resolve(window.FB);
    };
    script.onerror = () => {
      script.remove();
      sdk = undefined;
      reject(new Error("no sdk"));
    };
    document.head.appendChild(script);
  });
  return sdk;
}

const fromMeta = (origin: string) => {
  const { protocol, hostname } = new URL(origin);
  return protocol === "https:" && (hostname === "facebook.com" || hostname.endsWith(".facebook.com"));
};
const digits = (v: unknown) => (/^\d{5,30}$/.test(String(v)) ? String(v) : undefined);

/** Meta's sign-up window (Embedded Signup). `open` must run inside a click, or the browser blocks the window. */
export function useMetaSignup(config: { metaAppId: string; configId: string } | null) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const loaded = useRef<Sdk | null>(null);
  const session = useRef<Session | null>(null);
  const arrived = useRef<(() => void) | null>(null);
  const metaAppId = config?.metaAppId;

  useEffect(() => {
    if (!metaAppId) return;
    let live = true;
    loadSdk(metaAppId).then(
      (fb) => {
        loaded.current = fb;
        if (live) setState("ready");
      },
      () => live && setState("failed"),
    );
    function onMessage(event: MessageEvent) {
      if (!event.origin.startsWith("https:") || !fromMeta(event.origin) || typeof event.data !== "string") return;
      try {
        const { type, event: name, data } = JSON.parse(event.data) as { type?: string; event?: string; data?: Record<string, unknown> };
        if (type !== "WA_EMBEDDED_SIGNUP" || !name?.startsWith("FINISH")) return;
        session.current = { wabaId: digits(data?.waba_id), phoneNumberId: digits(data?.phone_number_id) };
        arrived.current?.();
      } catch {
        // Meta's SDK posts other messages too.
      }
    }
    window.addEventListener("message", onMessage);
    return () => {
      live = false;
      window.removeEventListener("message", onMessage);
    };
  }, [metaAppId]);

  // Null when the person closed the window before finishing.
  function open(): Promise<SignupResult | null> {
    session.current = null;
    return new Promise((resolve) => {
      loaded.current?.login(
        (response) => {
          const code = response.authResponse?.code;
          if (!code) return resolve(null);
          const finish = () => {
            clearTimeout(timer);
            arrived.current = null;
            resolve({ code, ...session.current });
          };
          const timer = setTimeout(finish, SESSION_WAIT_MS);
          arrived.current = finish;
          if (session.current) finish();
        },
        { config_id: config?.configId, response_type: "code", override_default_response_type: true, extras: {} },
      );
    });
  }

  return { state, open };
}
