import { RelayError, type Campaign, type ListSummary, type RelayClient } from "@relay/sdk";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CampaignEditor, CampaignForm, type AudienceProp } from "./campaign-form";
import { RelayProvider } from "./provider";

afterEach(cleanup);

const lists: ListSummary[] = [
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
  listIds: ["l1"],
  audienceKind: "lists",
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
    ...over,
  };
  const onDone = vi.fn();
  render(
    <RelayProvider client={{ campaigns } as unknown as RelayClient}>
      <CampaignForm id={id} lists={lists} onDone={onDone} audience={audience} />
    </RelayProvider>,
  );
  return { campaigns, onDone };
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const fillAll = () => {
  type("Name", "  Spring sale  ");
  type("From email", " hello@shop.test ");
  type("Subject", " Hi ");
  type("HTML", "<p>Hello</p>");
  type("Plain text", "Hello");
};

describe("CampaignForm create", () => {
  it("creates with trimmed fields, saves the rest and calls onDone", async () => {
    const { campaigns, onDone } = setup();
    fillAll();
    fireEvent.click(screen.getByLabelText("Customers"));
    fireEvent.click(screen.getByRole("button", { name: "Create campaign" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("c1"));
    expect(campaigns.create).toHaveBeenCalledWith({ name: "Spring sale" });
    expect(campaigns.update).toHaveBeenCalledWith("c1", { fromEmail: "hello@shop.test", subject: "Hi", html: "<p>Hello</p>", text: "Hello", listIds: ["l1"] });
  });

  it("shows required and invalid email messages before any request", () => {
    const { campaigns } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Create campaign" }));
    for (const m of ["Name is required", "From email is required", "Subject is required", "HTML is required"]) expect(screen.getByText(m)).toBeTruthy();
    type("From email", "not-an-email");
    fireEvent.click(screen.getByRole("button", { name: "Create campaign" }));
    expect(screen.getByText("Enter a valid email address")).toBeTruthy();
    expect(campaigns.create).not.toHaveBeenCalled();
  });

  it("disables submit while the request is pending", async () => {
    let finish!: (c: Campaign) => void;
    const { campaigns } = setup({ create: vi.fn(() => new Promise<Campaign>((r) => (finish = r))) });
    fillAll();
    fireEvent.click(screen.getByRole("button", { name: "Create campaign" }));
    const button = (await screen.findByRole("button", { name: "Saving" })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    finish(existing());
    await waitFor(() => expect(campaigns.update).toHaveBeenCalled());
  });

  it("shows the server's error text", async () => {
    const { onDone } = setup({ create: vi.fn().mockRejectedValue(new RelayError("sender not verified", 400)) });
    fillAll();
    fireEvent.click(screen.getByRole("button", { name: "Create campaign" }));
    expect((await screen.findByRole("alert")).textContent).toBe("sender not verified");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("shows the access wording when saving is refused with a 403", async () => {
    setup({ create: vi.fn().mockRejectedValue(new RelayError("forbidden", 403)) });
    fillAll();
    fireEvent.click(screen.getByRole("button", { name: "Create campaign" }));
    expect((await screen.findByRole("alert")).textContent).toBe("You don't have access to this");
  });

  it("does not create a second draft when saving the details failed", async () => {
    const update = vi.fn().mockRejectedValueOnce(new RelayError("sender not verified", 400)).mockResolvedValue(existing());
    const { campaigns, onDone } = setup({ update });
    fillAll();
    fireEvent.click(screen.getByRole("button", { name: "Create campaign" }));
    await screen.findByText("sender not verified");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("c1"));
    expect(campaigns.create).toHaveBeenCalledTimes(1);
  });
});

describe("CampaignForm edit", () => {
  it("loads the campaign and sends only the changed fields", async () => {
    const { campaigns, onDone } = setup({}, "c1");
    expect(((await screen.findByLabelText("Subject")) as HTMLInputElement).value).toBe("Hi");
    expect(campaigns.get).toHaveBeenCalledWith("c1");
    expect((screen.getByLabelText("Customers") as HTMLInputElement).checked).toBe(true);
    type("Subject", " Hello again ");
    fireEvent.click(screen.getByLabelText("Newsletter"));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("c1"));
    expect(campaigns.update).toHaveBeenCalledWith("c1", { subject: "Hello again", listIds: ["l1", "l2"] });
    expect(campaigns.create).not.toHaveBeenCalled();
  });

  it("makes no request when nothing changed", async () => {
    const { campaigns, onDone } = setup({}, "c1");
    await screen.findByLabelText("Subject");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("c1"));
    expect(campaigns.update).not.toHaveBeenCalled();
  });

  it.each(["sending", "sent"] as const)("renders a %s campaign read-only", async (status) => {
    setup({ get: vi.fn().mockResolvedValue(existing(status)) }, "c1");
    expect(await screen.findByText("This campaign can no longer be edited")).toBeTruthy();
    expect((screen.getByLabelText("Subject") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Customers") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("shows the access state for a 403", async () => {
    setup({ get: vi.fn().mockRejectedValue(new RelayError("forbidden", 403)) }, "c1");
    expect(await screen.findByText("You don't have access to this")).toBeTruthy();
  });
});

describe("CampaignForm audience slot", () => {
  const picker: AudienceProp = { render: (s) => <button type="button" onClick={() => s.onChange("group:g1")}>pick</button> };
  const create = () => screen.getByRole("button", { name: "Create campaign" });

  it("with an audience prop the lists fieldset is not rendered and the slot is", () => {
    setup({}, undefined, picker);
    expect(screen.queryByText("Lists")).toBeNull();
    expect(screen.queryByLabelText("Customers")).toBeNull();
    expect(screen.getByText("Audience")).toBeTruthy();
    expect(screen.getByText("pick")).toBeTruthy();
  });

  it("saving with a picked audience sends audienceKind hook and the query", async () => {
    const { campaigns, onDone } = setup({}, undefined, picker);
    fillAll();
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(create());
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("c1"));
    expect(campaigns.create).toHaveBeenCalledWith({ name: "Spring sale" });
    expect(campaigns.update).toHaveBeenCalledWith("c1", {
      fromEmail: "hello@shop.test",
      subject: "Hi",
      html: "<p>Hello</p>",
      text: "Hello",
      audienceKind: "hook",
      audienceQuery: "group:g1",
    });
  });

  it("saving with nothing picked shows the audience message and makes no create call", () => {
    const { campaigns } = setup({}, undefined, picker);
    fillAll();
    fireEvent.click(create());
    expect(screen.getByText("Choose who receives this")).toBeTruthy();
    expect(campaigns.create).not.toHaveBeenCalled();
  });

  it("an audience string over 1000 characters is refused in the form", () => {
    const { campaigns } = setup({}, undefined, { render: (s) => <button type="button" onClick={() => s.onChange("x".repeat(1001))}>pick</button> });
    fillAll();
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(create());
    expect(screen.getByText("That audience is too large. Narrow the segment.")).toBeTruthy();
    expect(campaigns.create).not.toHaveBeenCalled();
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
    expect(seen).toHaveBeenLastCalledWith("group:g9", false);
  });

  it("a scheduled campaign passes readOnly true to the slot", async () => {
    const seen = vi.fn();
    setup({ get: vi.fn().mockResolvedValue(existing("scheduled")) }, "c1", {
      render: (s) => {
        seen(s.readOnly);
        return null;
      },
    });
    await screen.findByText("This campaign can no longer be edited");
    expect(seen).toHaveBeenLastCalledWith(true);
  });
});

describe("CampaignEditor with the host's writes", () => {
  const writes = (over: Record<string, unknown> = {}) => ({ create: vi.fn().mockResolvedValue({ id: "c9" }), update: vi.fn().mockResolvedValue(undefined), ...over });

  it("creates, then sends only the rest, through the host's functions", async () => {
    const w = writes();
    const onDone = vi.fn();
    render(<CampaignEditor lists={[]} writes={w} onDone={onDone} />);
    fillAll();
    fireEvent.click(screen.getByText("Create campaign"));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("c9"));
    expect(w.create).toHaveBeenCalledWith({ name: "Spring sale" });
    expect(w.update).toHaveBeenCalledWith("c9", expect.objectContaining({ subject: expect.any(String) }));
  });

  it("shows a plain Error's message and stays on the form", async () => {
    const w = writes({ create: vi.fn().mockRejectedValue(new Error("Relay is busy. Try again.")) });
    const onDone = vi.fn();
    render(<CampaignEditor lists={[]} writes={w} onDone={onDone} />);
    fillAll();
    fireEvent.click(screen.getByText("Create campaign"));
    expect((await screen.findByRole("alert")).textContent).toBe("Relay is busy. Try again.");
    expect(onDone).not.toHaveBeenCalled();
  });
});
