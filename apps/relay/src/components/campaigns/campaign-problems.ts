import type { CampaignProblem } from "../../shared/campaign-problems";

export const PROBLEM_LABEL: Record<CampaignProblem, string> = {
  from_missing: "Choose a verified From address",
  subject_missing: "Add a subject",
  html_missing: "Write the email",
  text_missing: "Add some text to the email",
  audience_empty: "Choose at least one segment",
  audience_hook_missing: "Connect an app audience first",
  data_fields_need_hook: "{{data.*}} fields need the customer source, not a segment",
  unknown_fields: "Remove or replace the fields Relay does not know",
  unsubscribe_missing: "Add {{unsubscribe_url}} to the HTML and plain text",
  postal_address_missing: "Add a postal address and {{postal_address}} to the body",
};
