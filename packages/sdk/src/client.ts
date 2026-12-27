import { automations } from "./automations";
import { campaigns } from "./campaigns";
import { RelayError } from "./error";
import { segments } from "./segments";
import { messages } from "./messages";
import { templates } from "./templates";

export const DEFAULT_BASE_URL = "https://relay.a6n.ai";

export type RelayClientOptions = {
  baseUrl?: string;
  fetch?: typeof fetch;
  token?: string;
  getToken?: () => Promise<string>;
};

export type RequestOptions = { query?: Record<string, string | undefined>; body?: unknown };
export type Requester = <T = unknown>(method: string, path: string, opts?: RequestOptions) => Promise<T>;

export class RelayClientBase {
  readonly #base: string;
  readonly #fetch: typeof fetch;
  readonly #getToken?: () => Promise<string>;
  #token?: string;
  #refreshing?: Promise<void>;
  readonly campaigns = campaigns(this.request.bind(this));
  readonly messages = messages(this.request.bind(this));
  readonly automations = automations(this.request.bind(this));
  readonly segments = segments(this.request.bind(this));
  readonly templates = templates(this.request.bind(this));

  constructor(opts: RelayClientOptions) {
    if (!opts.token && !opts.getToken) throw new RelayError("token or getToken is required", 0);
    this.#base = `${(opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "")}/api/v1`;
    this.#fetch = opts.fetch ?? ((url, init) => fetch(url, init));
    this.#getToken = opts.getToken;
    this.#token = opts.token;
  }

  // One authenticated call. A 401 with getToken fetches a fresh token and retries once; the second answer is final.
  async request<T = unknown>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    if (!this.#token) await this.#refresh();
    const used = this.#token;
    let res = await this.#send(method, path, opts);
    if (res.status === 401 && this.#getToken) {
      await this.#refresh(used);
      res = await this.#send(method, path, opts);
    }
    return this.#read<T>(res);
  }

  // Parallel requests share one getToken call, and a request whose token was already replaced just uses the new one.
  async #refresh(stale?: string): Promise<void> {
    if (this.#token && this.#token !== stale) return;
    this.#refreshing ??= this.#getToken!()
      .then((t) => {
        this.#token = t;
      })
      .finally(() => {
        this.#refreshing = undefined;
      });
    await this.#refreshing;
  }

  #scrub(text: string): string {
    return this.#token ? text.split(this.#token).join("[redacted]") : text;
  }

  async #send(method: string, path: string, { query, body }: RequestOptions): Promise<Response> {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) params.set(k, v);
    const qs = params.toString();
    const headers: Record<string, string> = { authorization: `Bearer ${this.#token}` };
    if (body !== undefined) headers["content-type"] = "application/json";
    try {
      return await this.#fetch(`${this.#base}${path}${qs ? `?${qs}` : ""}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new RelayError("network error", 0);
    }
  }

  async #read<T>(res: Response): Promise<T> {
    if (res.status === 204) return undefined as T;
    const json = (await res.json().catch(() => undefined)) as Record<string, unknown> | undefined;
    if (!res.ok) {
      const text = typeof json?.error === "string" ? json.error : `HTTP ${res.status}`;
      throw new RelayError(this.#scrub(text), res.status, typeof json?.code === "string" ? this.#scrub(json.code) : undefined);
    }
    // A page keeps its cursor; a single record or a plain body comes back as it is.
    return (json && "data" in json && !("nextCursor" in json) ? json.data : json) as T;
  }
}

export type RelayClient = RelayClientBase;

export function createRelayClient(opts: RelayClientOptions): RelayClient {
  return new RelayClientBase(opts);
}
