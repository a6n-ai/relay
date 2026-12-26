// What a person can let an AI client do. Client-safe: the connect page shows the labels.
export const AI_SCOPES = {
  "relay:read": "Read your mailboxes, sent email, lists and settings",
  "relay:write": "Create and change apps, domains, templates, lists and settings",
  "relay:send": "Send email, start campaigns and create API keys",
} as const;

export type AiScope = keyof typeof AI_SCOPES;
