import type { Requester } from "./client";
import type { Automation, AutomationInput, AutomationPatch } from "./types";

export const automations = (r: Requester) => ({
  list: () => r<Automation[]>("GET", "/automations"),
  get: (id: string) => r<Automation>("GET", `/automations/${encodeURIComponent(id)}`),
  create: (input: AutomationInput) => r<Automation>("POST", "/automations", { body: input }),
  update: (id: string, patch: AutomationPatch) => r<Automation>("PATCH", `/automations/${encodeURIComponent(id)}`, { body: patch }),
  remove: (id: string) => r<void>("DELETE", `/automations/${encodeURIComponent(id)}`),
  enable: (id: string) => r<Automation>("POST", `/automations/${encodeURIComponent(id)}/enable`),
  disable: (id: string) => r<Automation>("POST", `/automations/${encodeURIComponent(id)}/disable`),
});
