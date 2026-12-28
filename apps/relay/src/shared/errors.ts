import { AppError } from "@foundry/commons/errors";

export type Status = 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500 | 503;
type Row = { status: Status; copy?: string; denied?: true };

// Errors thrown inside ClientDO cross Workers RPC, which keeps only the message, so the message string is the code.
// These strings are also stored in campaign.error / message.error and documented in the public API: never rename one.
// A row without `copy` shows the generic fallback in the UI. `denied` marks "you cannot see this here".
export const ERRORS = {
  forbidden: { status: 403, denied: true, copy: "Your role can't do this in this workspace." },
  "workspace suspended": { status: 403, denied: true, copy: "This workspace is suspended, so changes are paused." },
  "workspace changed": { status: 409, copy: "You switched workspace in another tab. Copy your changes, then reload this page." },
  "no workspace": { status: 403, denied: true, copy: "Pick or create a workspace first." },
  "not a member": { status: 403, denied: true, copy: "You are not a member of this workspace." },
  "mailbox cannot send": { status: 400, copy: "This mailbox only receives mail. Change it to send and receive before replying." },
  "not found": { status: 404, copy: "That item no longer exists. Refresh and try again." },
  "cross-origin write": { status: 403, copy: "This request was blocked. Reload the page and try again." },
  unauthorized: { status: 401, copy: "Your session has ended. Sign in again." },
  "password already set": { status: 409, copy: "A password is already set. Use Change password instead." },
  "invalid input": { status: 400, copy: "Some details are missing or not valid. Check the form and try again." },
  "invalid cursor": { status: 400, copy: "This page link has expired. Reload the page." },
  "invalid slug": { status: 400, copy: "Use lowercase letters, numbers and hyphens for the slug." },
  "slug taken": { status: 409, copy: "That slug is already used in this workspace." },
  "slug does not match": { status: 400 },
  "invalid domain": { status: 400, copy: "Enter a domain like example.com." },
  "invalid key name": { status: 400, copy: "Key names can be up to 32 characters." },
  "invalid address": { status: 400, copy: "Enter a valid email address." },
  "invalid quota": { status: 400, copy: "Quota must be a whole number, 0 or more." },
  "unknown region": { status: 400, copy: "That sending region is not available." },
  "address must use one of your domains": { status: 400, copy: "Add the domain first, then create addresses on it." },
  "address already exists": { status: 409, copy: "That address is already set up." },
  "already has access": { status: 409, copy: "That person or team already has access to this address." },
  "invalid bounce name": { status: 400, copy: "Use letters, numbers and hyphens only, like send." },
  "bounce name taken": { status: 409, copy: "That name already sends mail as its own domain. Choose another." },
  "bounce refused": { status: 503, copy: "Could not set the bounce domain. This does not hold up your mail." },
  "domain claimed": { status: 409, copy: "That domain is already used by another workspace." },
  "domain registered": { status: 409, copy: "That domain is already registered and cannot be added here." },
  "domain not verified": { status: 409, copy: "Verify the domain's DNS records before using it for a mailbox address." },
  "domain limit reached": { status: 409, copy: "This workspace has reached its sending domain limit." },
  "domain is protected": { status: 409, copy: "This domain is protected, so it can't be released or deleted here." },
  "domain cannot be released": { status: 409 },
  "domain name does not match": { status: 400, copy: "Type the domain name exactly to confirm the delete." },
  "invite limit reached": { status: 429, copy: "This workspace has reached its daily invite limit. Try again tomorrow." },
  "mailbox limit reached": { status: 409, copy: "This workspace has 100 mailboxes, the most during the beta. Remove one to add another." },
  "mailbox taken": { status: 409, copy: "That mailbox address is already in use. Pick another." },
  "role in use": { status: 409, copy: "Someone still has this role, or a pending invite uses it. Change their role or cancel the invite first." },
  "role name taken": { status: 409, copy: "A role with that name already exists." },
  "role limit reached": { status: 409, copy: "This workspace has the most custom roles it can have. Delete one first." },
  "personal mailbox": { status: 409, copy: "A personal mailbox can't be used for this." },
  "invite accepted": { status: 409, copy: "This invite is no longer open." },
  "invite rejected": { status: 409, copy: "This invite is no longer open." },
  "invite canceled": { status: 409, copy: "This invite is no longer open." },
  "invite expired": { status: 409, copy: "This invite is no longer open." },
  "this invite is for another email": { status: 403, copy: "This invite was sent to a different email address." },
  "self-serve workspaces have one app": { status: 403, copy: "This workspace already has its app." },
  "team not found": { status: 400, copy: "That team no longer exists." },
  "recipient opted out": { status: 409, copy: "This address opted out of mail, so it can't be removed here." },
  "cannot replay": { status: 409, copy: "This letter is missing its app or address, so it can't be retried. You can still delete it." },
  "address removed": { status: 409, copy: "The address this letter came to was removed, so it can't be retried. You can still delete it." },
  "raw letter missing": { status: 409, copy: "The original letter is no longer stored, so it can't be retried. You can still delete it." },
  "raw mail missing": { status: 409 },
  "delivery not failed": { status: 409, copy: "Only failed deliveries can be retried." },
  "webhook disabled": { status: 409, copy: "Turn this webhook on before retrying its deliveries." },
  "webhooks unavailable": { status: 503, copy: "Webhooks are unavailable right now. Try again later." },
  "webhook key not configured": { status: 503 },
  "whatsapp key not configured": { status: 503 },
  "whatsapp account in use": { status: 409, copy: "That WhatsApp account or Meta app is already connected in another workspace." },
  "whatsapp number in use": { status: 409, copy: "That WhatsApp number is already connected." },
  "missing email column": { status: 400, copy: "The CSV needs an email or phone column in its first row." },
  "too many rows": { status: 400, copy: "Import at most 10,000 contacts at a time." },
  "topic not found": { status: 404, copy: "This topic doesn't exist any more." },
  "topic in use": { status: 409, copy: "A campaign or automation uses this topic, so it can't be deleted." },
  "too many topics": { status: 409, copy: "An app can have at most 50 topics." },
  "contact exists": { status: 409, copy: "Another contact already has this email or phone number." },
  "contact mismatch": { status: 409, copy: "This email and phone number don't belong to the same contact. Check them under Contacts." },
  "contact unreachable": { status: 400, copy: "Enter an email or a phone number." },
  "contact email fixed": { status: 409, copy: "A contact's email can't be changed. Add the new address as another contact." },
  "segment in use": { status: 409, copy: "This segment is in use, so it can't be deleted." },
  "address suppressed": { status: 409, copy: "This address is suppressed, so it can't be added to a segment." },
  "campaign not editable": { status: 409, copy: "Only draft campaigns can be changed. This one has already been scheduled or sent." },
  "campaign not ready": { status: 409 },
  "unknown merge field": { status: 400, copy: "The body uses a merge field that doesn't exist. Check the merge field list." },
  "reply-to not valid": { status: 400, copy: "Enter one email address in Reply-To, or leave it empty." },
  "sender not verified": { status: 400, copy: "Choose a From address on a verified domain." },
  "sender not available": { status: 400 },
  no_default_sender: { status: 422, copy: "This app has no default From address. Choose one in the app's settings first." },
  "body too large": { status: 413 },
  "invalid schedule": { status: 400, copy: "Pick a time within the next year, not in the past." },
  "could not schedule": { status: 503, copy: "The campaign could not be scheduled. Try again in a moment." },
  "campaign not scheduled": { status: 409, copy: "This campaign is no longer scheduled. Refresh to see its current status." },
  "campaign not sending": { status: 409, copy: "This campaign is no longer sending. Refresh to see its current status." },
  "campaign not paused": { status: 409, copy: "This campaign is no longer paused. Refresh to see its current status." },
  "campaign not cancellable": { status: 409, copy: "This campaign can no longer be cancelled. Refresh to see its current status." },
  "could not resume": { status: 503, copy: "The campaign could not be resumed. Try again in a moment." },
  quota_exceeded: { status: 429, copy: "This workspace has used its monthly send limit. Try again next month." },
  daily_limit: { status: 429, copy: "This workspace has reached its daily send limit. A paused campaign carries on tomorrow; other mail can be sent again then." },
  "invalid country": { status: 400, copy: "Choose one of the listed countries." },
  access_decided: { status: 409, copy: "This request is already approved, so it can no longer be changed." },
  access_busy: { status: 429, copy: "Too many requests right now. Try again later, or email sales@a6n.ai." },
  sender_not_verified: { status: 422, copy: "Choose a From address on a verified domain." },
  complaint_rate_high: { status: 409, copy: "Sending is on hold: too many people marked recent mail as spam. Check who is on your segments and why you are mailing them, then ask for a review on Overview." },
  bounce_rate_high: { status: 409, copy: "Sending is on hold: too many addresses on recent mail bounced. Clean your segments, then ask for a review on Overview." },
  not_on_hold: { status: 409, copy: "Sending is not on hold, so there is nothing to review. Refresh the page." },
  sending_paused: { status: 403, copy: "Sending is paused for this workspace. Contact support to turn it back on." },
  workspace_suspended: { status: 403, copy: "This workspace is suspended, so sending is paused." },
  "unknown topic": { status: 400, copy: "That topic no longer exists. Refresh and try again." },
  "unknown segment": { status: 400, copy: "That segment no longer exists. Refresh and try again." },
  "unknown template": { status: 400, copy: "That template no longer exists. Refresh and try again." },
  too_many_recipients: { status: 409, copy: "This campaign has more recipients than one send allows." },
  run_failed: { status: 500, copy: "Sending hit an error and stopped. Resume to try again." },
  "template event taken": { status: 409, copy: "Another template already handles this event in this locale." },
  "template in use": { status: 409, copy: "An automation uses this template, so it can't be deleted." },
  "template changed": { status: 409, copy: "This template changed since you opened it. Reload to see the latest version." },
  "page changed": { status: 409, copy: "This page changed since you opened it. Reload to see the latest version." },
  "page not readable": { status: 400, copy: "Relay could not read this page. Reload and try again." },
  "page not ready": { status: 409, copy: "This page has problems to fix before it can be published." },
  "page too large": { status: 413, copy: "This page is too large. Remove some content and try again." },
  "email not readable": { status: 400, copy: "Relay could not read this email. Reload and try again." },
  "image too large": { status: 413, copy: "This image is over 5 MB. Choose a smaller one." },
  "not an image": { status: 400, copy: "Use a PNG, JPEG, GIF or WebP image." },
  "email too large": { status: 413, copy: "This email is too large. Remove some content and try again." },
  "made in a newer editor": { status: 409, copy: "This email was made in a newer version of the editor. Reload to update." },
  "campaign changed": { status: 409, copy: "Someone else changed this campaign. Reload it to see their version." },
  "nothing to undo": { status: 409, copy: "There is nothing to undo." },
  "nothing to publish": { status: 409, copy: "There are no unpublished changes." },
  "template not found": { status: 404, copy: "That template no longer exists. Refresh and try again." },
  "template disabled": { status: 409, copy: "This template is turned off, so it can't be sent." },
  "unsubscribe only on marketing": { status: 400, copy: "This template has an unsubscribe link, so it can only send as marketing mail." },
  "unsubscribe link required": { status: 400 },
  "automation not ready": { status: 409, copy: "This automation isn't ready. Check its segment, template, From address and postal address." },
  "automation uses data fields": {
    status: 409,
    copy: "This template uses {{data.*}} fields, which only an app audience fills. Automations send to segments, so remove them.",
  },
  audience_failed: { status: 409, copy: "Your app's audience could not be read." },
  "audience not saved": { status: 409, copy: "Save the audience settings first." },
  "unknown binding": { status: 400, copy: "That app audience connection is not available." },
  "audience hook unavailable": { status: 503, copy: "The app audience service is unavailable right now. Try again later." },
  "hook managed by platform admin": { status: 403, copy: "Relay manages this app audience, so it can't be changed here." },
  "could not create workspace": { status: 400 },
  template_missing: { status: 404 },
  template_disabled: { status: 409 },
  empty_subject: { status: 400 },
  queue_failed: { status: 503 },
  whatsapp_app_details: { status: 422, copy: "Meta did not accept this app ID and app secret. Copy both from your app's Basic settings." },
  whatsapp_token_invalid: { status: 422, copy: "This access token has ended, or it belongs to another Meta app. Make a new one." },
  whatsapp_token_scopes: { status: 422, copy: "This access token needs two permissions: whatsapp_business_management and whatsapp_business_messaging." },
  whatsapp_connect_refused: { status: 422, copy: "Meta did not let Relay open this WhatsApp account. Check its ID and that the token can use it." },
  whatsapp_no_numbers: { status: 422, copy: "This WhatsApp account has no phone number yet. Add one in Meta, then try again." },
  whatsapp_signup_unavailable: { status: 503, copy: "Connecting through Relay's Meta app is not open yet. Use your own Meta app." },
  whatsapp_signup_failed: { status: 422, copy: "Meta did not finish connecting. Start again." },
  whatsapp_number_not_found: { status: 404, copy: "That WhatsApp number is not available to this app." },
  whatsapp_assignee_no_access: { status: 422, copy: "That person cannot see this WhatsApp number. Give them access first." },
  whatsapp_file_type: { status: 422, copy: "WhatsApp does not take this kind of file." },
  whatsapp_file_too_large: { status: 413, copy: "This file is too large for WhatsApp." },
  whatsapp_file_not_found: { status: 404, copy: "That file is no longer available. Attach it again." },
  whatsapp_message_not_found: { status: 404, copy: "That message is not in this conversation, or WhatsApp has not accepted it yet." },
  whatsapp_template_not_found: { status: 404, copy: "This template does not exist on this WhatsApp account." },
  whatsapp_template_not_approved: { status: 422, copy: "Meta has not approved this template." },
  whatsapp_template_marketing: { status: 422, copy: "Meta counts this template as marketing. Send it with a WhatsApp campaign." },
  whatsapp_campaign_cancelled: { status: 422, copy: "The campaign was cancelled first." },
  whatsapp_campaign_time: { status: 422, copy: "Pick a time in the next 14 days." },
  whatsapp_campaign_state: { status: 409, copy: "This campaign has already moved on. Reload to see it." },
  whatsapp_template_mismatch: { status: 422, copy: "The values do not match what this template needs." },
  whatsapp_template_refused: { status: 422, copy: "Meta did not accept this. Check the list, then try again." },
  whatsapp_templates_unavailable: { status: 503, copy: "Relay could not get the templates from Meta. Try again later." },
  whatsapp_code_needs_phone: { status: 422, copy: "WhatsApp sends login codes only to a phone number." },
  whatsapp_opted_out: { status: 422, copy: "This customer replied STOP, so templates to them are blocked." },
  whatsapp_window_closed: { status: 422, copy: "More than 24 hours have passed since the customer's last message. Send a template instead." },
  "limits unavailable": { status: 503 },
  "exactly one grantee required": { status: 400 },
  "address does not belong to workspace": { status: 404 },
  "grantee does not belong to workspace": { status: 404 },
  "app does not belong to workspace": { status: 404 },
  "auth refused": { status: 403 },
  "workspace not empty": { status: 409 },
  "address in use": { status: 409 },
  "app archived": { status: 409, copy: "This app is archived. Restore it to make changes." },
  "app has history": { status: 409, copy: "This app has mail, sent campaigns or contacts, so it can't be deleted. Archive it instead." },
  "app has addresses": { status: 409 },
  "app has mailboxes": { status: 409, copy: "Team members' mailboxes live in this app, so it can't be deleted. Archive it instead." },
  "same app": { status: 409, copy: "The address is already in that app." },
  "rate limited": { status: 429 },
  "origin not registered": { status: 400 },
} as const satisfies Record<string, Row>;

export type ErrorCode = keyof typeof ERRORS;

// "address in use" has no fixed copy: its message names the campaigns and automations, so the console shows it as sent. This prefix is how the client tells it apart.
export const ADDRESS_IN_USE_LEAD = "Still the sender of";
// "app has addresses" names the addresses, so it has no fixed copy either.
export const APP_HAS_ADDRESSES_LEAD = "Move or delete these addresses first:";

// "whatsapp_template_refused" can carry Meta's own explanation after this.
export const META_REFUSED_LEAD = "Meta did not accept this template:";
// The same for "whatsapp_connect_refused".
export const META_REFUSED_CONNECT_LEAD = "Meta refused:";

// The message is the code unless a caller passes `message` to carry detail (a joined problem list, an upstream auth message).
export class RelayError extends AppError {
  constructor(
    readonly code: ErrorCode,
    status: Status = ERRORS[code].status,
    message: string = code,
    options?: ErrorOptions,
  ) {
    super(message, status);
    if (options?.cause !== undefined) this.cause = options.cause;
  }
}

export const fail = (code: ErrorCode, status?: Status, message?: string): never => {
  throw new RelayError(code, status, message);
};

// By message, so it also works for an error that crossed Workers RPC. Object.hasOwn keeps "constructor" out.
export function codeOf(err: unknown): ErrorCode | undefined {
  return err instanceof Error && Object.hasOwn(ERRORS, err.message) ? (err.message as ErrorCode) : undefined;
}

// The status a refusal answers with: an AppError carries it, and a ClientDO refusal that crossed RPC as a plain Error whose message is its code.
export function statusOf(err: unknown): Status | undefined {
  if (err instanceof AppError) return err.status as Status;
  const code = codeOf(err);
  return code && ERRORS[code].status;
}

export const copyOf = (code: string | null | undefined): string | undefined => {
  if (!code || !Object.hasOwn(ERRORS, code)) return undefined;
  return (ERRORS[code as ErrorCode] as Row).copy;
};

export const isDenied = (code: ErrorCode | undefined): boolean => code !== undefined && "denied" in ERRORS[code];
