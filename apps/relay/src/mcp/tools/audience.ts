import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { automationInput, automationPatch, postalAddress } from "../../console/schemas";
import { createAutomation, deleteAutomation, enableAutomation, getAutomation, listAutomations, updateAutomation } from "../../services/automations";
import {
  campaignOptions, campaignStats, cancelCampaign, createCampaign, deleteCampaign, getCampaign, listCampaigns, pauseCampaign, previewAudience, resumeCampaign,
  scheduleCampaign, setPostalAddress, testSendCampaign, unscheduleCampaign, updateCampaign,
} from "../../services/campaigns";
import { getContact, listContacts, updateContactDetails } from "../../services/contacts";
import { addMember, createSegment, deleteSegment, importCsv, segmentAppId, listSegments, listMembers, removeMember, updateSegment } from "../../services/segments";
import { campaignCreateInput, campaignPatch, contactInput, id, segmentInput, segmentPatch, templateInput, templatePatch } from "../../services/schemas";
import { addSuppression, listSuppressions } from "../../services/suppressions";
import { createTemplate, deleteTemplate, getTemplate, listTemplates, updateTemplate } from "../../services/templates";
import { emailSchema, memberInput } from "../../shared/schemas";
import type { Principal } from "../../services/principal";
import type { AutomationView } from "../../shared/views";
import { requireScope, ToolError } from "../caller";
import { READ, type ToolCtx, WRITE, workspaceTool } from "../tool";

const appId = id.describe("App id from list_apps");
const cursor = z.string().max(64).optional().describe("nextCursor from the last page");
const CSV_MAX = 1_000_000;
const liveConfirm = z.boolean().optional().describe("Needed only when a running automation is affected. Set to true after the person has agreed.");

export function audienceTools(server: McpServer, ctx: ToolCtx): void {
  const { env } = ctx;

  // A running automation emails by itself, so a change that feeds or alters one needs the send permission and a clear yes.
  async function guardLive(p: Principal, app: string, touches: (a: AutomationView) => boolean, confirm: boolean | undefined): Promise<void> {
    const live = (await listAutomations(env, p, app)).filter((a) => a.enabled && touches(a));
    if (!live.length) return;
    requireScope(ctx.caller, "relay:send");
    if (!confirm) throw new ToolError(`This changes what the running automation "${live[0]!.name}" emails to people. Ask the person, then pass confirm: true.`);
  }

  const TEMPLATES = READ("template", "read");
  const EDIT_TEMPLATES = WRITE("template", "write");
  workspaceTool(server, ctx, "list_templates", { title: "List templates", description: "Saved email templates of an app.", scope: "relay:read", need: TEMPLATES, input: { appId, cursor } }, (p, i) => listTemplates(env, p, i.appId, i.cursor));
  workspaceTool(server, ctx, "get_template", { title: "Get template", description: "One template with its full content.", scope: "relay:read", need: TEMPLATES, input: { templateId: id } }, (p, i) => getTemplate(env, p, i.templateId));
  workspaceTool(server, ctx, "create_template", { title: "Create template", description: "Saves an email template. Merge fields look like {{first_name}}. A marketing template must contain {{unsubscribe_url}} in both html and text.", scope: "relay:write", need: EDIT_TEMPLATES, input: { appId, template: templateInput } }, (p, i) => createTemplate(env, p, i.appId, i.template));
  workspaceTool(server, ctx, "update_template", { title: "Update template", description: "Changes the given parts of a template.", scope: "relay:write", need: EDIT_TEMPLATES, input: { templateId: id, changes: templatePatch, confirm: liveConfirm } }, async (p, i) => {
    await guardLive(p, (await getTemplate(env, p, i.templateId)).appId, (a) => a.templateId === i.templateId, i.confirm);
    return updateTemplate(env, p, i.templateId, i.changes);
  });
  workspaceTool(server, ctx, "delete_template", { title: "Delete template", description: "Deletes a template.", scope: "relay:write", destructive: true, need: EDIT_TEMPLATES, input: { templateId: id } }, (p, i) => deleteTemplate(env, p, i.templateId));

  const LISTS = READ("segment", "read");
  const EDIT_LISTS = WRITE("segment", "write");
  workspaceTool(server, ctx, "search_contacts", { title: "Search contacts", description: "Everyone in the workspace's Audience, with labels and segments.", scope: "relay:read", need: LISTS, input: { search: z.string().max(100).optional(), segmentId: id.optional(), section: z.string().max(100).optional(), tag: z.string().max(100).optional(), cursor } }, (p, i) => listContacts(env, p, { q: i.search, segmentId: i.segmentId, section: i.section, tag: i.tag, cursor: i.cursor }));
  workspaceTool(server, ctx, "get_contact", { title: "Get contact", description: "One contact with labels, segments, topic choices, and the mail and WhatsApp chats this person can open.", scope: "relay:read", need: LISTS, input: { contactId: id } }, (p, i) => getContact(env, p, i.contactId));
  workspaceTool(server, ctx, "update_contact", { title: "Update contact", description: "Replaces a contact's name, phone, section and tags. Send every field: a field sent empty is cleared. The email cannot change once set.", scope: "relay:write", need: EDIT_LISTS, input: { contactId: id, contact: contactInput } }, (p, i) => updateContactDetails(env, p, i.contactId, i.contact));
  workspaceTool(server, ctx, "list_segments", { title: "List segments", description: "Segments of an app.", scope: "relay:read", need: LISTS, input: { appId } }, (p, i) => listSegments(env, p, i.appId));
  workspaceTool(server, ctx, "create_segment", { title: "Create segment", description: "Creates a contact segment. consentSource says how these people agreed to get email: ask the person, never guess.", scope: "relay:write", need: EDIT_LISTS, input: { appId, segment: segmentInput } }, (p, i) => createSegment(env, p, i.appId, i.segment));
  workspaceTool(server, ctx, "update_segment", { title: "Update segment", description: "Renames a segment or corrects its consent.", scope: "relay:write", need: EDIT_LISTS, input: { segmentId: id, changes: segmentPatch } }, (p, i) => updateSegment(env, p, i.segmentId, i.changes));
  workspaceTool(server, ctx, "delete_segment", { title: "Delete segment", description: "Deletes a segment and its memberships.", scope: "relay:write", destructive: true, need: EDIT_LISTS, input: { segmentId: id } }, (p, i) => deleteSegment(env, p, i.segmentId));
  workspaceTool(server, ctx, "list_contacts", { title: "List contacts", description: "People on a segment.", scope: "relay:read", need: LISTS, input: { segmentId: id, cursor } }, (p, i) => listMembers(env, p, i.segmentId, i.cursor));
  workspaceTool(server, ctx, "add_contact", { title: "Add contact", description: "Adds one person to a segment, by email, phone or both. Set whatsappConsentAt only if they agreed to WhatsApp messages.", scope: "relay:write", need: EDIT_LISTS, input: { segmentId: id, contact: memberInput, confirm: liveConfirm } }, async (p, i) => {
    await guardLive(p, await segmentAppId(env, p, i.segmentId), (a) => a.segmentId === i.segmentId, i.confirm);
    return addMember(env, p, i.segmentId, i.contact);
  });
  workspaceTool(server, ctx, "import_contacts", { title: "Import contacts", description: "Adds many people from CSV text with a header row that has an email or phone column.", scope: "relay:write", need: WRITE("segment", "import"), input: { segmentId: id, csv: z.string().min(1).max(CSV_MAX), confirm: liveConfirm } }, async (p, i) => {
    await guardLive(p, await segmentAppId(env, p, i.segmentId), (a) => a.segmentId === i.segmentId, i.confirm);
    return importCsv(env, p, { segmentId: i.segmentId, csv: i.csv });
  });
  workspaceTool(server, ctx, "remove_contact", { title: "Remove contact", description: "Takes one person off a segment.", scope: "relay:write", destructive: true, need: EDIT_LISTS, input: { segmentId: id, memberId: id } }, (p, i) => removeMember(env, p, i.segmentId, i.memberId));

  const CAMPAIGNS = READ("campaign", "read");
  const EDIT_CAMPAIGNS = WRITE("campaign", "write");
  const SEND_CAMPAIGNS = WRITE("campaign", "send");
  const campaign = { campaignId: id };
  workspaceTool(server, ctx, "list_campaigns", { title: "List campaigns", description: "Campaigns of an app with their status.", scope: "relay:read", need: CAMPAIGNS, input: { appId, cursor } }, (p, i) => listCampaigns(env, p, i.appId, i.cursor));
  workspaceTool(server, ctx, "get_campaign", { title: "Get campaign", description: "One campaign with its results so far.", scope: "relay:read", need: CAMPAIGNS, input: campaign }, async (p, i) => ({ campaign: await getCampaign(env, p, i.campaignId), stats: await campaignStats(env, p, i.campaignId) }));
  workspaceTool(server, ctx, "get_campaign_options", { title: "Campaign options", description: "Senders and segments a campaign can use, and the postal address marketing email must show.", scope: "relay:read", need: CAMPAIGNS, input: { appId } }, (p, i) => campaignOptions(env, p, i.appId));
  workspaceTool(server, ctx, "set_postal_address", { title: "Set postal address", description: "Sets the business postal address shown in marketing email. Ask the person for it.", scope: "relay:write", need: WRITE("settings", "write"), input: { address: postalAddress } }, (p, i) => setPostalAddress(env, p, i.address));
  workspaceTool(server, ctx, "create_campaign", { title: "Create campaign", description: "Creates a draft. Nothing is sent. Fill it in with update_campaign.", scope: "relay:write", need: EDIT_CAMPAIGNS, input: { appId, campaign: campaignCreateInput } }, (p, i) => createCampaign(env, p, i.appId, i.campaign));
  workspaceTool(server, ctx, "update_campaign", { title: "Update campaign", description: "Changes a draft: sender, subject, content and segments.", scope: "relay:write", need: EDIT_CAMPAIGNS, input: { ...campaign, changes: campaignPatch } }, (p, i) => updateCampaign(env, p, i.campaignId, i.changes));
  workspaceTool(server, ctx, "delete_campaign", { title: "Delete campaign", description: "Deletes a campaign.", scope: "relay:write", destructive: true, need: EDIT_CAMPAIGNS, input: campaign }, (p, i) => deleteCampaign(env, p, i.campaignId));
  workspaceTool(server, ctx, "preview_campaign_audience", { title: "Preview audience", description: "How many people a campaign would reach. Tell the person this number before start_campaign.", scope: "relay:read", need: CAMPAIGNS, input: campaign }, (p, i) => previewAudience(env, p, i.campaignId));
  workspaceTool(server, ctx, "send_campaign_test", { title: "Send test", description: "Sends the campaign only to the signed-in person.", scope: "relay:send", need: EDIT_CAMPAIGNS, input: campaign }, (p, i) => testSendCampaign(env, p, i.campaignId));
  workspaceTool(
    server,
    ctx,
    "start_campaign",
    { title: "Start campaign", description: "Emails everyone in the campaign's audience, now or at a set time. First show the person the subject, the sender and the number from preview_campaign_audience.", scope: "relay:send", destructive: true, need: SEND_CAMPAIGNS, input: { ...campaign, at: z.iso.datetime({ offset: true }).optional().describe("When to send, such as 2027-01-15T09:00:00+08:00. Leave out to send now.") } },
    (p, i) => scheduleCampaign(env, p, i.campaignId, i.at ? Date.parse(i.at) : Date.now()),
  );
  workspaceTool(server, ctx, "unschedule_campaign", { title: "Unschedule campaign", description: "Turns a scheduled campaign back into a draft.", scope: "relay:write", need: SEND_CAMPAIGNS, input: campaign }, (p, i) => unscheduleCampaign(env, p, i.campaignId));
  workspaceTool(server, ctx, "pause_campaign", { title: "Pause campaign", description: "Pauses a campaign that is sending.", scope: "relay:write", need: SEND_CAMPAIGNS, input: campaign }, (p, i) => pauseCampaign(env, p, i.campaignId));
  workspaceTool(server, ctx, "resume_campaign", { title: "Resume campaign", description: "Continues a paused campaign.", scope: "relay:send", destructive: true, need: SEND_CAMPAIGNS, input: campaign }, (p, i) => resumeCampaign(env, p, i.campaignId));
  workspaceTool(server, ctx, "cancel_campaign", { title: "Cancel campaign", description: "Stops a campaign for good. Email already sent cannot be taken back.", scope: "relay:write", destructive: true, need: SEND_CAMPAIGNS, input: campaign }, (p, i) => cancelCampaign(env, p, i.campaignId));

  workspaceTool(server, ctx, "list_automations", { title: "List automations", description: "Emails sent by themselves after someone joins a segment.", scope: "relay:read", need: CAMPAIGNS, input: { appId } }, (p, i) => listAutomations(env, p, i.appId));
  workspaceTool(server, ctx, "create_automation", { title: "Create automation", description: "Sends a template to each person some hours after they join a segment.", scope: "relay:write", need: SEND_CAMPAIGNS, input: { appId, automation: automationInput } }, (p, i) => createAutomation(env, p, i.appId, i.automation));
  workspaceTool(server, ctx, "update_automation", { title: "Update automation", description: "Changes an automation.", scope: "relay:write", need: SEND_CAMPAIGNS, input: { automationId: id, changes: automationPatch, confirm: liveConfirm } }, async (p, i) => {
    await guardLive(p, (await getAutomation(env, p, i.automationId)).appId, (a) => a.id === i.automationId, i.confirm);
    return updateAutomation(env, p, i.automationId, i.changes);
  });
  workspaceTool(server, ctx, "start_automation", { title: "Start automation", description: "Turns an automation on, so it emails people by itself.", scope: "relay:send", destructive: true, need: SEND_CAMPAIGNS, input: { automationId: id } }, (p, i) => enableAutomation(env, p, i.automationId, true));
  workspaceTool(server, ctx, "stop_automation", { title: "Stop automation", description: "Turns an automation off.", scope: "relay:write", need: SEND_CAMPAIGNS, input: { automationId: id } }, (p, i) => enableAutomation(env, p, i.automationId, false));
  workspaceTool(server, ctx, "delete_automation", { title: "Delete automation", description: "Deletes an automation.", scope: "relay:write", destructive: true, need: SEND_CAMPAIGNS, input: { automationId: id } }, (p, i) => deleteAutomation(env, p, i.automationId));

  workspaceTool(server, ctx, "list_suppressions", { title: "List suppressions", description: "Addresses Relay will not email, and why: a bounce, a complaint, an unsubscribe or a manual block.", scope: "relay:read", need: READ("sending", "read"), input: { startsWith: z.string().max(254).optional(), cursor } }, (p, i) => listSuppressions(env, p, { prefix: i.startsWith, cursor: i.cursor }));
  // Lifting a suppression stays in the console: it mails someone who bounced, complained or opted out.
  workspaceTool(server, ctx, "add_suppression", { title: "Block address", description: "Stops all email to an address.", scope: "relay:write", need: WRITE("sending", "write"), input: { email: emailSchema } }, (p, i) => addSuppression(env, p, { email: i.email }));
}
