import type { WhatsAppSendJob } from "../core/jobs";
import { describeError } from "../core/log";
import { markSeen, type SendOutcome, sendWhatsApp, uploadMedia } from "../core/whatsapp/meta";
import { clientFor } from "../do/client";
import type { WhatsAppClaim } from "../do/whatsapp";
import type { Env } from "../env";
import { loadWhatsAppSender, openLoginCode } from "../services/whatsapp-numbers";

// Keeps one busy conversation from holding a consumer; the rest continues in a new job.
const MAX_PER_JOB = 25;

// A job names a conversation, not a message: it sends everything queued there, oldest first.
export async function handleWhatsAppSendBatch(batch: MessageBatch<WhatsAppSendJob>, env: Env, fetchImpl: typeof fetch = fetch): Promise<void> {
  await Promise.all(
    batch.messages.map(async (message) => {
      try {
        const delaySeconds = await drain(env, message.body, fetchImpl);
        if (delaySeconds === null) message.ack();
        else message.retry({ delaySeconds });
      } catch (err) {
        console.error("whatsapp-send: job failed, retrying", message.body?.conversationId, describeError(err));
        message.retry({ delaySeconds: 30 });
      }
    }),
  );
}

async function drain(env: Env, job: WhatsAppSendJob, fetchImpl: typeof fetch): Promise<number | null> {
  const { workspaceId, conversationId, numberId } = job;
  // Before any claim: a failure here must not leave a claimed message that was never sent.
  const sender = await loadWhatsAppSender(env, workspaceId, numberId);
  const stub = clientFor(env, workspaceId);
  for (let i = 0; i < MAX_PER_JOB; i++) {
    const claim = await stub.claimWhatsApp(workspaceId, conversationId, sender !== null);
    if (claim.kind === "empty") return null;
    if (claim.kind === "wait") return claim.seconds;
    // The Durable Object fails everything queued when there is no sender, so a claim always has one.
    if (!sender) throw new Error("claimed without a sender");
    const outcome = await deliver(env, workspaceId, sender, claim, fetchImpl);
    const { retryInSeconds } = await stub.recordWhatsApp(workspaceId, claim.messageId, claim.attempt, outcome);
    if (retryInSeconds !== null) return retryInSeconds;
    if (outcome.kind === "accepted" && claim.answers) await markSeen(sender, claim.answers, fetchImpl);
  }
  await env.WHATSAPP_SEND.send(job);
  return null;
}

type Sender = { token: string; phoneNumberId: string };

async function deliver(env: Env, workspaceId: string, sender: Sender, claim: Extract<WhatsAppClaim, { kind: "claimed" }>, fetchImpl: typeof fetch): Promise<SendOutcome> {
  const { messageId, content, recipient, file, metaMediaId, codeEnc } = claim;
  if (codeEnc) {
    let code: string;
    try {
      code = await openLoginCode(env, workspaceId, codeEnc);
    } catch {
      return { kind: "rejected", error: "Relay could not read the login code" };
    }
    const outcome = await sendWhatsApp(sender, { ...recipient, messageId, content, code }, fetchImpl);
    // Meta can quote what it refused, and errors are kept.
    return outcome.kind === "accepted" ? outcome : { ...outcome, error: outcome.error.replaceAll(code, "[code]") };
  }
  if (!file) return sendWhatsApp(sender, { ...recipient, messageId, content, metaMediaId }, fetchImpl);
  let object: R2ObjectBody | null;
  try {
    object = await env.MAIL.get(file.key);
  } catch {
    return { kind: "retry", error: "Relay could not read the file" };
  }
  if (!object) return { kind: "rejected", error: "whatsapp_file_not_found" };
  const upload = await uploadMedia(sender, { body: object.body, size: object.size, contentType: file.contentType }, fetchImpl);
  if (upload.kind !== "uploaded") return upload;
  return sendWhatsApp(sender, { ...recipient, messageId, content, metaMediaId: upload.metaMediaId }, fetchImpl);
}
