import { RelayError, type Campaign, type CampaignStats, type RelayClient } from "@relay/sdk";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CampaignDetail, CampaignView } from "./campaign-view";
import { RelayProvider } from "./provider";

afterEach(cleanup);

const campaign = (status: Campaign["status"]): Campaign => ({
  id: "c1",
  appId: "a1",
  name: "Spring sale",
  status,
  fromEmail: "hello@shop.test",
  subject: "Hi",
  segmentIds: ["l1"],
  audienceKind: "segments",
  audienceQuery: null,
  scheduledAt: null,
  runSeq: 1,
  startedAt: null,
  finishedAt: null,
  recipients: 10,
  error: null,
  createdAt: 0,
  updatedAt: 0,
  html: "<p>x</p>",
  text: "x",
});

const stats: CampaignStats = { total: 10, queued: 0, sent: 8, failed: 0, suppressed: 0, delivered: 7, opened: 4, clicked: 2, bounced: 1, complained: 0, unsubscribed: 0 };

function setup(status: Campaign["status"], over: Record<string, unknown> = {}, segments: { list: () => Promise<unknown> } = { list: vi.fn().mockResolvedValue([]) }) {
  const campaigns = {
    get: vi.fn().mockResolvedValue(campaign(status)),
    stats: vi.fn().mockResolvedValue(stats),
    pause: vi.fn().mockResolvedValue(undefined),
    resume: vi.fn().mockResolvedValue({ runSeq: 2 }),
    cancel: vi.fn().mockResolvedValue({ dropped: 0 }),
    schedule: vi.fn().mockResolvedValue({ runSeq: 2 }),
    ...over,
  };
  const onBack = vi.fn();
  const onEdit = vi.fn();
  render(
    <RelayProvider client={{ campaigns, segments } as unknown as RelayClient}>
      <CampaignView id="c1" onBack={onBack} onEdit={onEdit} />
    </RelayProvider>,
  );
  return { campaigns, onBack, onEdit };
}

const buttons = () => screen.getAllByRole("button").map((b) => b.textContent);

describe("CampaignView", () => {
  it("loads the campaign and shows the counters", async () => {
    const { campaigns } = setup("sent");
    expect(await screen.findByText("Spring sale")).toBeTruthy();
    expect(campaigns.get).toHaveBeenCalledWith("c1");
    expect(campaigns.stats).toHaveBeenCalledWith("c1");
    for (const [label, value] of [["Sent", "8"], ["Delivered", "7"], ["Opened", "4"], ["Clicked", "2"], ["Bounced", "1"]]) {
      const tile = (await screen.findByText(label, { selector: "p" })).parentElement!;
      expect(within(tile).getByText(value)).toBeTruthy();
    }
    expect(screen.getByText("8 of 10 sent")).toBeTruthy();
  });

  it.each([
    ["draft", ["Back", "Edit", "Schedule"]],
    ["scheduled", ["Back", "Cancel campaign"]],
    ["sending", ["Back", "Pause"]],
    ["paused", ["Back", "Resume", "Cancel campaign"]],
    ["sent", ["Back"]],
    ["cancelled", ["Back"]],
  ] as const)("a %s campaign offers the right actions", async (status, expected) => {
    setup(status);
    await screen.findByText("Spring sale");
    expect(buttons()).toEqual(expected);
  });

  it("goes back and to the editor", async () => {
    const { onBack, onEdit } = setup("draft");
    await screen.findByText("Spring sale");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onEdit).toHaveBeenCalledWith("c1");
  });

  it("schedules a draft at the chosen time", async () => {
    const { campaigns } = setup("draft");
    await screen.findByText("Spring sale");
    const button = screen.getByRole("button", { name: "Schedule" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Send at"), { target: { value: "2030-01-02T09:30" } });
    fireEvent.click(button);
    await waitFor(() => expect(campaigns.schedule).toHaveBeenCalledWith("c1", new Date("2030-01-02T09:30").getTime()));
    await waitFor(() => expect(campaigns.get).toHaveBeenCalledTimes(2));
  });

  it("pauses a sending campaign then reloads", async () => {
    const { campaigns } = setup("sending");
    fireEvent.click(await screen.findByRole("button", { name: "Pause" }));
    await waitFor(() => expect(campaigns.pause).toHaveBeenCalledWith("c1"));
    await waitFor(() => expect(campaigns.get).toHaveBeenCalledTimes(2));
    expect(campaigns.stats).toHaveBeenCalledTimes(2);
  });

  it("resumes a paused campaign", async () => {
    const { campaigns } = setup("paused");
    fireEvent.click(await screen.findByRole("button", { name: "Resume" }));
    await waitFor(() => expect(campaigns.resume).toHaveBeenCalledWith("c1"));
  });

  it("cancels only after a confirm", async () => {
    const { campaigns } = setup("paused");
    fireEvent.click(await screen.findByRole("button", { name: "Cancel campaign" }));
    expect(campaigns.cancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep campaign" }));
    expect(campaigns.cancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel campaign" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, cancel campaign" }));
    await waitFor(() => expect(campaigns.cancel).toHaveBeenCalledWith("c1"));
    await waitFor(() => expect(campaigns.get).toHaveBeenCalledTimes(2));
  });

  it("shows the error text of a rejected action without throwing", async () => {
    const { campaigns } = setup("sending", { pause: vi.fn().mockRejectedValue(new RelayError("campaign not running", 409)) });
    fireEvent.click(await screen.findByRole("button", { name: "Pause" }));
    expect((await screen.findByRole("alert")).textContent).toBe("campaign not running");
    expect(campaigns.get).toHaveBeenCalledTimes(1);
  });

  it("shows the access wording when an action is refused with a 403", async () => {
    setup("sending", { pause: vi.fn().mockRejectedValue(new RelayError("forbidden", 403)) });
    fireEvent.click(await screen.findByRole("button", { name: "Pause" }));
    expect((await screen.findByRole("alert")).textContent).toBe("You don't have access to this");
  });

  it("shows the access state for a 403", async () => {
    setup("sent", { get: vi.fn().mockRejectedValue(new RelayError("forbidden", 403)) });
    expect(await screen.findByText("You don't have access to this")).toBeTruthy();
  });
});

describe("CampaignDetail on data the host holds", () => {
  const show = (status: Campaign["status"], run = vi.fn().mockResolvedValue(undefined)) => {
    render(<CampaignDetail campaign={campaign(status)} stats={stats} run={run} onBack={vi.fn()} onEdit={vi.fn()} />);
    return run;
  };

  it("hands the host what the button asks for, with no Relay client around", async () => {
    const run = show("sending");
    fireEvent.click(screen.getByText("Pause"));
    await waitFor(() => expect(run).toHaveBeenCalledWith({ kind: "pause" }));
  });

  it("schedules at the picked time", async () => {
    const run = show("draft");
    fireEvent.change(screen.getByLabelText("Send at"), { target: { value: "2030-01-02T03:04" } });
    fireEvent.click(screen.getByText("Schedule"));
    await waitFor(() => expect(run).toHaveBeenCalledWith({ kind: "schedule", at: new Date("2030-01-02T03:04").getTime() }));
  });

  it("shows a plain Error's message, and keeps the confirm open", async () => {
    show("paused", vi.fn().mockRejectedValue(new Error("This campaign can no longer be cancelled.")));
    fireEvent.click(screen.getByText("Cancel campaign"));
    fireEvent.click(screen.getByText("Yes, cancel campaign"));
    expect((await screen.findByRole("alert")).textContent).toBe("This campaign can no longer be cancelled.");
    expect(screen.getByText("Yes, cancel campaign")).toBeTruthy();
  });
});

describe("CampaignView segments", () => {
  it("names the audience from the app's segments", async () => {
    setup("draft", {}, { list: vi.fn().mockResolvedValue([{ id: "l1", appId: "a1", name: "Members", consentSource: "import_other", consentNote: null, members: 3, createdAt: 0 }]) });
    expect(await screen.findByText("Members")).toBeTruthy();
  });

  it("still shows the campaign when the segments cannot be read", async () => {
    setup("draft", {}, { list: vi.fn().mockRejectedValue(new Error("nope")) });
    expect(await screen.findByText("Spring sale")).toBeTruthy();
    expect(await screen.findByText("1 segment")).toBeTruthy();
  });
});

describe("CampaignDetail content", () => {
  it("shows the email and its subject", () => {
    render(<CampaignDetail campaign={campaign("draft")} stats={stats} run={vi.fn()} onBack={vi.fn()} onEdit={vi.fn()} />);
    expect(screen.getByTitle("Email preview").getAttribute("srcdoc")).toContain("<p>x</p>");
    expect(screen.getByText("Hi")).toBeTruthy();
  });

  it("says so when the campaign has no content", () => {
    render(<CampaignDetail campaign={{ ...campaign("draft"), html: "" }} stats={stats} run={vi.fn()} onBack={vi.fn()} onEdit={vi.fn()} />);
    expect(screen.getByText("No content yet")).toBeTruthy();
  });

  it("names the audience from the segments it is given", () => {
    const segments = [{ id: "l1", appId: "a1", name: "Members", consentSource: "import_other", consentNote: null, members: 3, createdAt: 0 }] as never;
    render(<CampaignDetail campaign={campaign("draft")} stats={stats} segments={segments} run={vi.fn()} onBack={vi.fn()} onEdit={vi.fn()} />);
    expect(screen.getByText("Members")).toBeTruthy();
  });
});
