import type { Campaign, SegmentSummary } from "@relay/sdk";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CampaignSummary } from "./campaign-summary";

afterEach(cleanup);

const base: Campaign = {
  id: "c1",
  appId: "a1",
  name: "Spring sale",
  status: "draft",
  fromEmail: "hello@shop.test",
  subject: "Spring is here",
  segmentIds: ["l1", "l2"],
  audienceKind: "segments",
  audienceQuery: null,
  scheduledAt: null,
  runSeq: 0,
  startedAt: null,
  finishedAt: null,
  recipients: 0,
  error: null,
  createdAt: 0,
  updatedAt: 0,
  html: "<p>x</p>",
  text: "x",
};
const list = (id: string, name: string): SegmentSummary => ({ id, appId: "a1", name, consentSource: "import_other", consentNote: null, members: 3, createdAt: 0 });

describe("CampaignSummary", () => {
  it("names the segments when it has them", () => {
    render(<CampaignSummary campaign={base} segments={[list("l1", "Members"), list("l2", "Trials")]} />);
    expect(screen.getByText("Members, Trials")).toBeTruthy();
  });

  it("counts the segments when a name is missing", () => {
    render(<CampaignSummary campaign={base} segments={[list("l1", "Members")]} />);
    expect(screen.getByText("2 segments")).toBeTruthy();
  });

  it("reads a rule audience as the rule, never as zero segments", () => {
    render(<CampaignSummary campaign={{ ...base, audienceKind: "hook", audienceQuery: "active", segmentIds: [] }} />);
    expect(screen.getByText("Rule: active")).toBeTruthy();
    expect(screen.queryByText(/0 segments/)).toBeNull();
  });

  it("a draft is not scheduled and has no run times", () => {
    render(<CampaignSummary campaign={base} />);
    expect(screen.getByText("Not scheduled")).toBeTruthy();
    expect(screen.queryByText("Started")).toBeNull();
    expect(screen.queryByText("Finished")).toBeNull();
  });

  it("shows run times once it has run", () => {
    render(<CampaignSummary campaign={{ ...base, status: "sent", startedAt: Date.now() - 3_600_000, finishedAt: Date.now() - 1_800_000, recipients: 30 }} />);
    expect(screen.getByText("Started")).toBeTruthy();
    expect(screen.getByText("1h ago")).toBeTruthy();
    expect(screen.getByText("30")).toBeTruthy();
  });

  it("puts an error where it cannot be missed", () => {
    render(<CampaignSummary campaign={{ ...base, status: "paused", error: "sender not verified" }} />);
    expect(screen.getByRole("alert").textContent).toContain("sender not verified");
  });

  it("says when there is no sender yet", () => {
    render(<CampaignSummary campaign={{ ...base, fromEmail: null }} />);
    expect(screen.getByText("Not set")).toBeTruthy();
  });
});
