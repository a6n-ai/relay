import { RelayError, type Campaign, type SegmentSummary, type RelayClient } from "@relay/sdk";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CampaignEditor, CampaignForm, type AudienceProp } from "./campaign-form";
import { RelayProvider } from "./provider";

// CodeMirror needs a real layout engine; a textarea stands in for the pane (value in, onChange out).
vi.mock("./parts/email-code-pane", () => ({
  default: ({ value, onChange, readOnly }: { value: string; onChange: (v: string) => void; readOnly?: boolean }) => (
    <textarea aria-label="Email HTML" value={value} readOnly={readOnly} onChange={(e) => onChange(e.target.value)} />
  ),
}));

afterEach(cleanup);

const segments: SegmentSummary[] = [
  { id: "l1", appId: "a1", name: "Customers", consentSource: "purchase", consentNote: null, members: 5, createdAt: 0 },
  { id: "l2", appId: "a1", name: "Newsletter", consentSource: "express_optin", consentNote: null, members: 9, createdAt: 0 },
];

const existing = (status: Campaign["status"] = "draft"): Campaign => ({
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
  runSeq: 0,
  startedAt: null,
  finishedAt: null,
  recipients: 0,
  error: null,
  createdAt: 0,
  updatedAt: 0,
  html: "<p>Hello</p>",
  text: "Hello",
});

function setup(over: Record<string, unknown> = {}, id?: string, audience?: AudienceProp) {
  const campaigns = {
    create: vi.fn().mockResolvedValue(existing()),
    update: vi.fn().mockResolvedValue(existing()),
    get: vi.fn().mockResolvedValue(existing()),
    schedule: vi.fn().mockResolvedValue({ runSeq: 1 }),
    ...over,
  };
  const onDone = vi.fn();
  render(
    <RelayProvider client={{ campaigns } as unknown as RelayClient}>
      <CampaignForm id={id} segments={segments} onDone={onDone} audience={audience} />
    </RelayProvider>,
  );
  return { campaigns, onDone };
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const fillContent = () => {
  type("Name", "  Spring sale  ");
  type("From email", " hello@shop.test ");
  type("Subject", " Hi ");
  type("Email HTML", "<p>Hello</p>");
};
const next = () => fireEvent.click(screen.getByRole("button", { name: "Continue" }));
const toAudience = async () => {
  fillContent();
  next();
  await screen.findByText("Segments");
};
const toReview = async () => {
  await toAudience();
  fireEvent.click(screen.getByLabelText("Customers"));
  next();
  await screen.findByText("When to send");
};

describe("CampaignForm content step", () => {
  it("says what is missing, one thing at a time, and does not move", async () => {
    setup();
    await screen.findByLabelText("Email HTML");
    const cont = screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement;
    expect(screen.getByText("Add a name to continue.")).toBeTruthy();
    expect(cont.disabled).toBe(true);
    type("Name", "Spring");
    expect(screen.getByText("Add a From email to continue.")).toBeTruthy();
    type("From email", "not-an-email");
    expect(screen.getByText("Enter a valid From email address.")).toBeTruthy();
    type("From email", "a@b.co");
    expect(screen.getByText("Add a subject line to continue.")).toBeTruthy();
    type("Subject", "Hi");
    expect(screen.getByText("Add the email content to continue.")).toBeTruthy();
    type("Email HTML", "<p>x</p>");
    expect(cont.disabled).toBe(false);
  });

  it("saves on Continue: creates with the trimmed name, then sends the rest with the plain text derived from the html", async () => {
    const { campaigns } = setup();
    fillContent();
    next();
    await screen.findByText("Segments");
    expect(campaigns.create).toHaveBeenCalledWith({ name: "Spring sale" });
    expect(campaigns.update).toHaveBeenCalledWith("c1", { fromEmail: "hello@shop.test", subject: "Hi", html: "<p>Hello</p>", text: "Hello" });
  });

  it("stays on the step with the server's words when the save fails", async () => {
    setup({ create: vi.fn().mockRejectedValue(new RelayError("sender not verified", 400)) });
    fillContent();
    next();
    expect((await screen.findByRole("alert")).textContent).toBe("sender not verified");
    expect(screen.getByLabelText("Name")).toBeTruthy();
  });

  it("shows the access wording when saving is refused with a 403", async () => {
    setup({ create: vi.fn().mockRejectedValue(new RelayError("forbidden", 403)) });
    fillContent();
    next();
    expect((await screen.findByRole("alert")).textContent).toBe("You don't have access to this");
  });

  it("does not create a second draft when saving the details failed", async () => {
    const update = vi.fn().mockRejectedValueOnce(new Error("busy")).mockResolvedValue(existing());
    const { campaigns } = setup({ update });
    fillContent();
    next();
    await screen.findByText("busy");
    next();
    await screen.findByText("Segments");
    expect(campaigns.create).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(2);
  });

  it("Save draft then Continue before the first save lands makes one draft, not two", async () => {
    let release!: (v: Campaign) => void;
    const create = vi.fn().mockReturnValue(new Promise<Campaign>((r) => (release = r)));
    const { campaigns } = setup({ create });
    fillContent();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    next();
    release(existing());
    await screen.findByText("Segments");
    expect(campaigns.create).toHaveBeenCalledTimes(1);
  });

  it("Back keeps what was typed", async () => {
    setup();
    await toAudience();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect((screen.getByLabelText("Subject") as HTMLInputElement).value).toBe(" Hi ");
  });

  it("Save draft saves without moving", async () => {
    const { campaigns } = setup();
    fillContent();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("Draft saved")).toBeTruthy();
    expect(campaigns.create).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Subject")).toBeTruthy();
  });

  it("Save draft needs a name", () => {
    const { campaigns } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(screen.getByText("Add a name to save.")).toBeTruthy();
    expect(campaigns.create).not.toHaveBeenCalled();
  });
});

describe("CampaignForm audience step with segments", () => {
  it("needs a segment before Continue", async () => {
    setup();
    await toAudience();
    expect(screen.getByText("Choose at least one segment.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Newsletter"));
    expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("sends the chosen segments on Continue", async () => {
    const { campaigns } = setup();
    await toAudience();
    fireEvent.click(screen.getByLabelText("Customers"));
    next();
    await screen.findByText("When to send");
    expect(campaigns.update).toHaveBeenLastCalledWith("c1", { segmentIds: ["l1"] });
  });
});

describe("CampaignForm audience slot", () => {
  const picker: AudienceProp = { render: (s) => <button type="button" onClick={() => s.onChange("group:g1")}>pick</button> };
  const toSlot = async () => {
    fillContent();
    next();
    await screen.findByText("pick");
  };

  it("with an audience prop the segments are not rendered and the slot is", async () => {
    setup({}, undefined, picker);
    await toSlot();
    expect(screen.queryByLabelText("Customers")).toBeNull();
    expect(screen.getByText("Audience", { selector: "legend" })).toBeTruthy();
  });

  it("a picked audience is saved as a hook with its query", async () => {
    const { campaigns } = setup({}, undefined, picker);
    await toSlot();
    fireEvent.click(screen.getByText("pick"));
    next();
    await screen.findByText("When to send");
    expect(campaigns.update).toHaveBeenLastCalledWith("c1", { audienceKind: "hook", audienceQuery: "group:g1" });
  });

  it("nothing picked blocks the step", async () => {
    setup({}, undefined, picker);
    await toSlot();
    expect(screen.getByText("Choose who receives this.")).toBeTruthy();
  });

  it("an audience string over 1000 characters is refused", async () => {
    setup({}, undefined, { render: (s) => <button type="button" onClick={() => s.onChange("x".repeat(1001))}>pick</button> });
    await toSlot();
    fireEvent.click(screen.getByText("pick"));
    expect(screen.getByText("That audience is too large. Narrow the segment.")).toBeTruthy();
  });

  it("passes the saved value and readOnly false for a draft", async () => {
    const seen = vi.fn();
    setup({ get: vi.fn().mockResolvedValue({ ...existing(), audienceKind: "hook", audienceQuery: "group:g9" }) }, "c1", {
      render: (s) => {
        seen(s.value, s.readOnly);
        return null;
      },
    });
    await screen.findByLabelText("Subject");
    next();
    await waitFor(() => expect(seen).toHaveBeenLastCalledWith("group:g9", false));
  });
});

describe("CampaignForm review and send", () => {
  it("lists what will go out", async () => {
    setup();
    await toReview();
    expect(screen.getByText("Spring sale")).toBeTruthy();
    expect(screen.getByText("hello@shop.test")).toBeTruthy();
    expect(screen.getByText("Customers")).toBeTruthy();
    expect(screen.getByTitle("Email preview").getAttribute("srcdoc")).toContain("<p>Hello</p>");
  });

  it("names a merge field nobody provides and blocks sending", async () => {
    setup();
    fillContent();
    type("Email HTML", "<p>Hi {{nope}}</p>");
    next();
    await screen.findByText("Segments");
    fireEvent.click(screen.getByLabelText("Customers"));
    next();
    await screen.findByText("When to send");
    expect(screen.getByText("The email uses {{nope}}, which is not available.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send now" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Fix the problems above first.")).toBeTruthy();
  });

  it("sends now: saves, schedules at this moment, then hands over", async () => {
    const { campaigns, onDone } = setup();
    await toReview();
    const before = Date.now();
    fireEvent.click(screen.getByRole("button", { name: "Send now" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("c1"));
    const [id, at] = campaigns.schedule.mock.calls[0]!;
    expect(id).toBe("c1");
    expect(at).toBeGreaterThanOrEqual(before);
  });

  it("schedules for a picked time, and needs one", async () => {
    const { campaigns, onDone } = setup();
    await toReview();
    fireEvent.click(screen.getByLabelText("Schedule for later"));
    expect((screen.getByRole("button", { name: "Schedule" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Pick a send time.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Send at"), { target: { value: "2030-01-02T03:04" } });
    fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("c1"));
    expect(campaigns.schedule).toHaveBeenCalledWith("c1", new Date("2030-01-02T03:04").getTime());
  });

  it("shows the refusal and stays when Relay will not send", async () => {
    const { onDone } = setup({ schedule: vi.fn().mockRejectedValue(new Error("This campaign is not ready to send.")) });
    await toReview();
    fireEvent.click(screen.getByRole("button", { name: "Send now" }));
    expect((await screen.findByRole("alert")).textContent).toBe("This campaign is not ready to send.");
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe("CampaignForm edit", () => {
  it("loads the campaign and sends only the changed fields", async () => {
    const { campaigns } = setup({}, "c1");
    await screen.findByLabelText("Subject");
    type("Subject", "Hello there");
    next();
    await screen.findByText("Segments");
    expect(campaigns.create).not.toHaveBeenCalled();
    expect(campaigns.update).toHaveBeenCalledWith("c1", { subject: "Hello there" });
  });

  it("makes no request when nothing changed", async () => {
    const { campaigns } = setup({}, "c1");
    await screen.findByLabelText("Subject");
    next();
    await screen.findByText("Segments");
    expect(campaigns.update).not.toHaveBeenCalled();
  });

  it("shows the access state for a 403", async () => {
    setup({ get: vi.fn().mockRejectedValue(new RelayError("forbidden", 403)) }, "c1");
    expect(await screen.findByText("You don't have access to this")) .toBeTruthy();
  });

  it("a scheduled campaign opens read-only: nothing to save, no draft button", async () => {
    const seen = vi.fn();
    const { campaigns } = setup({ get: vi.fn().mockResolvedValue(existing("scheduled")) }, "c1", {
      render: (s) => {
        seen(s.readOnly);
        return null;
      },
    });
    await screen.findByText("This campaign can no longer be edited");
    expect((screen.getByLabelText("Subject") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
    next();
    await waitFor(() => expect(seen).toHaveBeenLastCalledWith(true));
    expect(campaigns.update).not.toHaveBeenCalled();
  });
});

describe("CampaignEditor's review", () => {
  it("previews the footer that will be added", () => {
    const writes = { create: vi.fn(), update: vi.fn() };
    render(<CampaignEditor campaign={existing()} segments={segments} writes={writes} onDone={vi.fn()} step="review" onStep={vi.fn()} />);
    expect(document.querySelector("iframe")!.getAttribute("srcdoc")).toContain("Unsubscribe");
    screen.getByText(/added at the end/);
  });
});

describe("CampaignEditor and the fields Relay fills", () => {
  it("previews them filled, and does not call them unavailable", () => {
    const writes = { create: vi.fn(), update: vi.fn() };
    const campaign = { ...existing(), html: '<p>Hi</p><p>{{postal_address}}</p><a href="{{unsubscribe_url}}">Leave</a>' };
    render(<CampaignEditor campaign={campaign} segments={segments} writes={writes} onDone={vi.fn()} step="review" onStep={vi.fn()} />);
    expect(screen.queryByRole("alert")).toBeNull();
    const preview = document.querySelector("iframe")!.getAttribute("srcdoc")!;
    expect(preview).toContain("Your postal address");
    expect(preview).not.toContain("{{");
  });
});

describe("CampaignEditor's footer preview", () => {
  it("shows the sender's name and the real postal address", () => {
    const writes = { create: vi.fn(), update: vi.fn() };
    const footer = { address: "130 Westmore Drive", names: { "hello@shop.test": "Tiffin Grab" } };
    render(<CampaignEditor campaign={existing()} segments={segments} writes={writes} onDone={vi.fn()} step="review" onStep={vi.fn()} footer={footer} />);
    const preview = document.querySelector("iframe")!.getAttribute("srcdoc")!;
    expect(preview).toContain("subscribed to updates from Tiffin Grab.");
    expect(preview).toContain("130 Westmore Drive");
  });
});

describe("CampaignEditor with the app's senders", () => {
  const writes = () => ({ create: vi.fn().mockResolvedValue({ id: "c9" }), update: vi.fn().mockResolvedValue(undefined) });
  const fill = () => {
    type("Name", "Spring sale");
    type("Subject", "Hi");
    type("Email HTML", "<p>Hello</p>");
  };
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save draft" }));

  it("shows the only sender instead of asking for one, and saves it", async () => {
    const w = writes();
    render(<CampaignEditor segments={segments} writes={w} onDone={vi.fn()} senders={["info@shop.test"]} />);
    expect(screen.queryByRole("textbox", { name: "From email" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "From email" })).toBeNull();
    screen.getByText("info@shop.test");
    fill();
    save();
    await waitFor(() => expect(w.update).toHaveBeenCalledWith("c9", expect.objectContaining({ fromEmail: "info@shop.test" })));
  });

  it("offers a choice when there are several, the first chosen", async () => {
    const w = writes();
    render(<CampaignEditor segments={segments} writes={w} onDone={vi.fn()} senders={["info@shop.test", "hi@shop.test"]} />);
    const from = screen.getByRole<HTMLSelectElement>("combobox", { name: "From email" });
    expect(from.value).toBe("info@shop.test");
    fireEvent.change(from, { target: { value: "hi@shop.test" } });
    fill();
    save();
    await waitFor(() => expect(w.update).toHaveBeenCalledWith("c9", expect.objectContaining({ fromEmail: "hi@shop.test" })));
  });

  it("replaces a draft's address that is not one of them", async () => {
    const w = writes();
    render(<CampaignEditor campaign={{ ...existing(), fromEmail: "typed@elsewhere.test" }} segments={segments} writes={w} onDone={vi.fn()} senders={["info@shop.test"]} />);
    save();
    await waitFor(() => expect(w.update).toHaveBeenCalledWith("c1", { fromEmail: "info@shop.test" }));
  });

  it("keeps what a sent campaign was sent from", () => {
    render(<CampaignEditor campaign={{ ...existing("sent"), fromEmail: "old@shop.test" }} segments={segments} writes={writes()} onDone={vi.fn()} senders={["info@shop.test"]} step="content" onStep={vi.fn()} />);
    screen.getByDisplayValue("old@shop.test");
  });

  it("still asks when the host knows no sender", () => {
    render(<CampaignEditor segments={segments} writes={writes()} onDone={vi.fn()} senders={[]} />);
    screen.getByRole("textbox", { name: "From email" });
  });
});

describe("CampaignEditor with the host's writes", () => {
  const writes = (over: Record<string, unknown> = {}) => ({ create: vi.fn().mockResolvedValue({ id: "c9" }), update: vi.fn().mockResolvedValue(undefined), ...over });

  it("without run, the last step saves and hands over", async () => {
    const w = writes();
    const onDone = vi.fn();
    render(<CampaignEditor segments={segments} writes={w} onDone={onDone} />);
    fillContent();
    next();
    await screen.findByText("Segments");
    fireEvent.click(screen.getByLabelText("Customers"));
    next();
    fireEvent.click(await screen.findByRole("button", { name: "Save campaign" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("c9"));
    expect(w.create).toHaveBeenCalledWith({ name: "Spring sale" });
  });

  it("shows a plain Error's message and stays", async () => {
    const w = writes({ create: vi.fn().mockRejectedValue(new Error("Relay is busy. Try again.")) });
    render(<CampaignEditor segments={segments} writes={w} onDone={vi.fn()} />);
    fillContent();
    next();
    expect((await screen.findByRole("alert")).textContent).toBe("Relay is busy. Try again.");
  });

  it("a host step past an unfinished one falls back to it", () => {
    render(<CampaignEditor segments={segments} writes={writes()} onDone={vi.fn()} step="review" onStep={vi.fn()} />);
    expect(screen.queryByText("When to send")).toBeNull();
    expect(screen.getByLabelText("Name")).toBeTruthy();
  });

  it("lets the host keep the step in the URL", () => {
    const onStep = vi.fn();
    render(<CampaignEditor campaign={existing()} segments={segments} writes={writes()} onDone={vi.fn()} step="audience" onStep={onStep} />);
    expect(screen.getByText("Segments")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onStep).toHaveBeenCalledWith("content");
  });
});
