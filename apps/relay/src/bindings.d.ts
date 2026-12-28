import type { AudienceRequest } from "./core/audience-protocol";
import type { CampaignRunParams } from "./core/campaign-run";
import type { InboundJob, SendJob, WebhookJob, WhatsAppEventJob, WhatsAppMediaJob, WhatsAppSendJob, WhatsAppTemplatesJob } from "./core/jobs";
import type { OpsParams } from "./core/ops-params";
import type { SesEventJob } from "./core/ses-events";
import type { EditorBinding } from "@foundry/editor/server";
import type { ClientDO } from "./do/client-do";

// Ambient, so the ClientDO type does not make env.ts and the files ClientDO imports a cycle.
// Global so that cloudflare:workers `env` is typed with the same bindings.
declare global {
  namespace Cloudflare {
    interface Env {
      ASSETS: Fetcher;
      EDITOR: EditorBinding;
      SECURITY_DB: D1Database;
      CORE_DB: D1Database;
      CLIENT: DurableObjectNamespace<ClientDO>;
      MAIL: R2Bucket;
      IMAGES: R2Bucket;
      SEND: Queue<SendJob>;
      WHATSAPP_SEND: Queue<WhatsAppSendJob>;
      WHATSAPP_EVENTS: Queue<WhatsAppEventJob | WhatsAppMediaJob | WhatsAppTemplatesJob>;
      SES_EVENTS: Queue<SesEventJob>;
      INBOUND: Queue<InboundJob>;
      WEBHOOKS: Queue<WebhookJob>;
      CAMPAIGNS: Workflow<CampaignRunParams>;
      OPS: Workflow<OpsParams>;
      API_LIMIT: RateLimit;
      BETTER_AUTH_SECRET: string;
      BETTER_AUTH_URL: string;
      GOOGLE_CLIENT_ID?: string;
      GOOGLE_CLIENT_SECRET?: string;
      OTP_MAILER?: "memory" | "console" | "ses";
      INVITE_MAILER?: "memory" | "console" | "ses";
      // Where a new access request is announced; unset means no email, the request still shows in Admin.
      ACCESS_NOTIFY_EMAIL?: string;
      DEV_OTP_PEEK?: "1";
      SEED_SECRET?: string;
      INTERNAL_SECRET?: string;
      AWS_ACCESS_KEY_ID?: string;
      AWS_SECRET_ACCESS_KEY?: string;
      SES_EVENT_TOPIC_ARNS?: string;
      SYSTEM_FROM_EMAIL?: string;
      SYSTEM_FROM_NAME?: string;
      SYSTEM_SES_REGION?: string;
      SES_TRANSPORT?: "memory";
      // Comma-separated; new sending_domain rows for these are inserted protected. Defaults to the list in core/protected-domains.ts.
      PROTECTED_DOMAINS?: string;
      WEBHOOK_SECRET_KEY?: string;
      // Base64 of 32 random bytes; encrypts WhatsApp access tokens at rest.
      WHATSAPP_TOKEN_KEY?: string;
      // From Relay's Meta app: the secret signs its webhooks; the verify token is a random string also entered in its webhook settings.
      WHATSAPP_APP_SECRET?: string;
      // Relay's Meta app and its sign-up configuration. Clients can connect through Relay's app once both are set.
      WHATSAPP_APP_ID?: string;
      WHATSAPP_SIGNUP_CONFIG_ID?: string;
      WHATSAPP_VERIFY_TOKEN?: string;
      UNSUBSCRIBE_SECRET?: string;
      // PEM private key that signs Domain Connect links. Its public half is a TXT record at _dck1.domainconnect.a6n.ai.
      DOMAIN_CONNECT_PRIVATE_KEY?: string;
      // Optional so a deploy works without the client Workers bound.
      TIFFIN_AUDIENCE?: { resolveAudience(request: AudienceRequest): Promise<unknown> };
      GHARKA_AUDIENCE?: { resolveAudience(request: AudienceRequest): Promise<unknown> };
    }
  }
}
