/** What Relay turns away, with the answer its API gives (docs: help/errors). */
export const REFUSALS = [
  { title: "Marketing to someone who unsubscribed", answer: "suppressed" },
  { title: "Mail to an address that bounced or reported spam", answer: "suppressed" },
  { title: "Marketing with no unsubscribe link", answer: "400 unsubscribe link required" },
  { title: "Mail from an address you never verified", answer: "422 sender_not_verified" },
  { title: "More than your quota", answer: "429 quota_exceeded" },
] as const;
