import { type WhatsAppFileKind, whatsappFileRule } from "../../shared/whatsapp";

export function fileProblem(file: Pick<File, "name" | "size" | "type">): string | null {
  const rule = whatsappFileRule(file.type);
  if (!rule) return `WhatsApp cannot send ${file.name}. Choose a photo, video, audio file, PDF or Office document.`;
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size <= rule.max) return null;
  const max = rule.max < 1024 * 1024 ? `${rule.max / 1024} KB` : `${rule.max / 1024 / 1024} MB`;
  return `${file.name} is too large. WhatsApp allows up to ${max} for this kind of file.`;
}

// Sent as the request body, not through a server function, which would hold the whole file in memory.
async function post<T>(path: string, query: Record<string, string>, file: File): Promise<T> {
  const res = await fetch(`${path}?${new URLSearchParams(query)}`, { method: "POST", headers: { "content-type": file.type }, body: file });
  const reply = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  // The error is a code that errorText turns into plain words.
  if (!res.ok || !reply) throw new Error(reply?.error ?? "upload failed");
  return reply;
}

export const uploadFile = (conversationId: string, file: File) =>
  post<{ mediaId: string; type: WhatsAppFileKind }>("/api/console/whatsapp/uploads", { conversationId, filename: file.name }, file);

export const uploadNewChatFile = (numberId: string, file: File) =>
  post<{ mediaId: string; type: WhatsAppFileKind }>("/api/console/whatsapp/uploads", { numberId, filename: file.name }, file);

// Goes to Meta, who looks at it when reviewing the template.
export const uploadSampleFile = (accountId: string, file: File) =>
  post<{ handle: string }>("/api/console/whatsapp/template-sample", { accountId }, file);

// Goes to Meta once, for everyone in the campaign.
export const uploadCampaignFile = (numberId: string, file: File) =>
  post<{ mediaId: string }>("/api/console/whatsapp/campaign-file", { numberId }, file);
