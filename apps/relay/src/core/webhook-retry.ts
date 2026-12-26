export type WebhookClaim =
  | { kind: "skip" }
  | { kind: "busy"; retryInSeconds: number }
  | { kind: "deliver"; attempt: number; url: string; body: string; headers: Record<string, string> };

export type WebhookOutcome = { ok: true; status: number } | { ok: false; status?: number; error: string };
