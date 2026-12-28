import type { Campaign } from "@relay/sdk";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CampaignEditor } from "./campaign-form";
import type { DesignSlot, EmailDesign } from "./parts/campaign-design";

afterEach(cleanup);

const segments = [{ id: "l1", appId: "a1", name: "Customers", consentSource: "purchase" as const, consentNote: null, members: 5, createdAt: 0 }];
const email = (text: string): EmailDesign => ({ subject: "Hi", previewText: "", content: { text } });
const campaign: Campaign = {
  id: "c1",
  appId: "a1",
  name: "Spring sale",
  status: "draft",
  fromEmail: "hello@shop.test",
  subject: "Hi",
  segmentIds: ["l1"],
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
  html: "<p>Old</p>",
  text: "Old",
};

function setup({ held, opened, checks = [], html = "<p>Checked</p>" }: { html?: string; held?: Campaign; opened?: Partial<DesignSlot["opened"]>; checks?: { id: string; text: string; blocking: boolean }[] } = {}) {
  let rev = opened?.rev ?? 0;
  const calls: string[] = [];
  const design = {
    opened: { value: email("one"), rev: 0, canUndo: false, imported: false, ...opened },
    save: vi.fn(async () => {
      calls.push("save");
      return { rev: ++rev };
    }),
    review: vi.fn(async () => ({ html, checks })),
    undo: vi.fn(async () => ({ rev: ++rev, value: email("before") })),
    sendTest: vi.fn(async () => undefined),
    render: ({ value, onChange, onBeforeConvert }) => (
      <div>
        <p data-testid="design">{JSON.stringify(value.content)}</p>
        <button onClick={() => onChange({ ...value, content: { text: "two" } })}>Edit email</button>
        <button onClick={() => onChange({ ...value, subject: "" })}>Clear subject</button>
        <button onClick={() => void onBeforeConvert()}>Switch</button>
      </div>
    ),
  } satisfies DesignSlot;
  const writes = {
    create: vi.fn(async () => {
      calls.push("create");
      return { id: "c9" };
    }),
    update: vi.fn(async () => void calls.push("update")),
  };
  const run = vi.fn(async () => undefined);
  render(<CampaignEditor {...(held ? { campaign: held } : {})} segments={segments} senders={["hello@shop.test"]} writes={writes} run={run} design={design} onDone={vi.fn()} />);
  return { design, writes, run, calls };
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const toReview = async () => {
  press("Continue");
  await screen.findByText("Customers");
  press("Continue");
  await screen.findByRole("button", { name: "Send test" });
};

describe("the campaign form with the app's own editor", () => {
  it("shows the editor in place of the subject and HTML fields", () => {
    setup({ held: campaign });
    expect(screen.getByTestId("design").textContent).toContain("one");
    expect(screen.queryByLabelText("Subject")).toBeNull();
    expect(screen.queryByText("HTML")).toBeNull();
  });

  it("creates a new campaign first, then saves its details and its email, and never writes html itself", async () => {
    const { design, writes, calls } = setup();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Dal week" } });
    press("Edit email");
    press("Save draft");
    await screen.findByText("Draft saved");
    expect(calls).toEqual(["create", "update", "save"]);
    expect(writes.update).toHaveBeenCalledWith("c9", { fromEmail: "hello@shop.test" });
    expect(design.save).toHaveBeenCalledWith("c9", { rev: 0, value: { ...email("two") } });
  });

  it("saves only what changed, from the newest revision", async () => {
    const { design, writes } = setup({ held: campaign, opened: { rev: 4 } });
    press("Save draft");
    await screen.findByText("Draft saved");
    expect([writes.update.mock.calls.length, design.save.mock.calls.length]).toEqual([0, 0]);
    press("Edit email");
    press("Save draft");
    await waitFor(() => expect(design.save).toHaveBeenCalledTimes(1));
    expect(design.save).toHaveBeenLastCalledWith("c1", expect.objectContaining({ rev: 4 }));
    press("Clear subject");
    press("Save draft");
    await waitFor(() => expect(design.save).toHaveBeenCalledTimes(2));
    expect(design.save).toHaveBeenLastCalledWith("c1", expect.objectContaining({ rev: 5 }));
  });

  it("offers the original back after an old email is first saved", async () => {
    const { design } = setup({ held: campaign, opened: { rev: 2, imported: true } });
    expect(screen.queryByRole("button", { name: "Undo last editor switch" })).toBeNull();
    press("Edit email");
    press("Save draft");
    fireEvent.click(await screen.findByRole("button", { name: "Undo last editor switch" }));
    await screen.findByText("Earlier email restored");
    expect(design.undo).toHaveBeenCalledWith("c1", 3);
    expect(screen.getByTestId("design").textContent).toContain("before");
  });

  it("keeps the email from before a switch between visual and HTML", async () => {
    const { design } = setup({ held: campaign });
    press("Edit email");
    press("Switch");
    await waitFor(() => expect(design.save).toHaveBeenCalledTimes(1));
    press("Clear subject");
    press("Save draft");
    await waitFor(() => expect(design.save).toHaveBeenLastCalledWith("c1", expect.objectContaining({ keep: "conversion" })));
  });

  it("checks the saved email before it can be sent, and sends a test", async () => {
    const { design, run } = setup({ held: campaign });
    await toReview();
    expect(design.review).toHaveBeenCalledWith("c1");
    press("Send test");
    await screen.findByText("Test sent to your email");
    expect(design.sendTest).toHaveBeenCalledWith("c1");
    press("Send now");
    await waitFor(() => expect(run).toHaveBeenCalled());
  });

  it("holds the send while the email uses a field that is not available", async () => {
    const { run } = setup({ held: campaign, html: "<p>Hi {{nope}}</p>" });
    await toReview();
    expect(screen.getByText("The email uses {{nope}}, which is not available.")).toBeTruthy();
    press("Send now");
    expect(await screen.findByText("Fix the problems above first.")).toBeTruthy();
    expect(run).not.toHaveBeenCalled();
  });

  it("holds the send while the email has a blocking problem", async () => {
    const { run } = setup({ held: campaign, checks: [{ id: "empty", text: "The email is empty.", blocking: true }] });
    await toReview();
    expect(screen.getByText("The email is empty.").getAttribute("role")).toBe("alert");
    press("Send now");
    expect(await screen.findByText("Fix the problems above first.")).toBeTruthy();
    expect(run).not.toHaveBeenCalled();
  });
});
