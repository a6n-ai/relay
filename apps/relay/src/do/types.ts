import type * as schema from "./client-schema";

export type AttachmentView = {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  contentId: string | null;
  position: number;
};

export type MessageView = typeof schema.message.$inferSelect & { html: string | null; attachments: AttachmentView[] };

// What a console reply adds to a send: it lands in an existing conversation, written by a person, answering a received message.
export type ReplyExtra = { threadId: string; writtenBy: string; addressId: string; inReplyTo: string | null; rfcReferences: string | null };

export type SendResult = { messageId: string; status: "queued" | "sent" | "failed" | "suppressed"; duplicate: boolean };
