import { RelayError, type CampaignSummary, type RelayClient } from "@relay/sdk";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Campaigns } from "./campaigns";
import { RelayProvider } from "./provider";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const campaign = (over: Partial<CampaignSummary> = {}): CampaignSummary => ({
  id: "c1",
  appId: "a1",
  name: "Spring sale",
  status: "draft",
  fromEmail: null,
  subject: "Hi",
  segmentIds: [],
  audienceKind: "segments",
  audienceQuery: null,
  scheduledAt: null,
  runSeq: 0,
  startedAt: null,
  finishedAt: null,
  recipients: 0,
  error: null,
  createdAt: 0,
  updatedAt: Date.now() - 3 * 86_400_000,
  ...over,
});

function setup(list: ReturnType<typeof vi.fn>) {
  const onOpen = vi.fn();
  const onCreate = vi.fn();
  const client = { campaigns: { list } } as unknown as RelayClient;
  render(
    <RelayProvider client={client}>
      <Campaigns onOpen={onOpen} onCreate={onCreate} />
    </RelayProvider>,
  );
  return { onOpen, onCreate };
}

describe("Campaigns", () => {
  it("renders name, status and updated time", async () => {
    setup(vi.fn().mockResolvedValue({ data: [campaign({ status: "paused" })], nextCursor: null }));
    expect(await screen.findByText("Spring sale")).toBeTruthy();
    expect(screen.getByRole("cell", { name: "Paused" })).toBeTruthy();
    expect(screen.getByText("3d ago")).toBeTruthy();
  });

  it("opens a row", async () => {
    const { onOpen } = setup(vi.fn().mockResolvedValue({ data: [campaign()], nextCursor: null }));
    fireEvent.click(await screen.findByRole("button", { name: "Spring sale" }));
    expect(onOpen).toHaveBeenCalledWith("c1");
  });

  it("creates from the toolbar", async () => {
    const { onCreate } = setup(vi.fn().mockResolvedValue({ data: [campaign()], nextCursor: null }));
    fireEvent.click(await screen.findByRole("button", { name: "Create campaign" }));
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it("pages with Load more", async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce({ data: [campaign()], nextCursor: "n1" })
      .mockResolvedValueOnce({ data: [campaign({ id: "c2", name: "Autumn sale" })], nextCursor: null });
    setup(list);
    fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Autumn sale")).toBeTruthy();
    expect(list).toHaveBeenLastCalledWith("n1", {});
  });

  it("shows the empty state with a create action", async () => {
    const { onCreate } = setup(vi.fn().mockResolvedValue({ data: [], nextCursor: null }));
    expect(await screen.findByText("No campaigns yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create campaign" }));
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it("shows the access state for a 403", async () => {
    setup(vi.fn().mockRejectedValue(new RelayError("forbidden", 403)));
    expect(await screen.findByText("You don't have access to this")).toBeTruthy();
  });

  it("shows the toolbar with a quiet loading state on the first load", async () => {
    let resolve!: (v: unknown) => void;
    setup(vi.fn().mockReturnValue(new Promise((r) => (resolve = r))));
    expect(screen.getByRole("status").textContent).toBe("Loading");
    await act(async () => resolve({ data: [campaign()], nextCursor: null }));
    expect(screen.getByLabelText("Search")).toBeTruthy();
    expect(screen.getByLabelText("Status")).toBeTruthy();
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["All statuses", "Draft", "Scheduled", "Sending", "Paused", "Sent", "Cancelled"]);
  });

  it("searches after a pause in typing and keeps the input mounted", async () => {
    const list = vi.fn().mockResolvedValue({ data: [campaign()], nextCursor: null });
    setup(list);
    const input = (await screen.findByPlaceholderText("Search campaigns")) as HTMLInputElement;
    vi.useFakeTimers();
    fireEvent.change(input, { target: { value: "  spri" } });
    fireEvent.change(input, { target: { value: "  spring " } });
    await act(async () => void vi.advanceTimersByTime(200));
    expect(list).toHaveBeenCalledTimes(1);
    await act(async () => void vi.advanceTimersByTime(60));
    expect(list).toHaveBeenLastCalledWith(undefined, { q: "spring" });
    expect(screen.getByPlaceholderText("Search campaigns")).toBe(input);
  });

  it("filters by status", async () => {
    const list = vi.fn().mockResolvedValue({ data: [campaign()], nextCursor: null });
    setup(list);
    fireEvent.change(await screen.findByLabelText("Status"), { target: { value: "sent" } });
    await vi.waitFor(() => expect(list).toHaveBeenLastCalledWith(undefined, { status: "sent" }));
  });

  it("shows no match with a way to clear the filters", async () => {
    const list = vi.fn().mockImplementation(async (_cursor, filter) => ({ data: filter.status ? [] : [campaign()], nextCursor: null }));
    setup(list);
    fireEvent.change(await screen.findByLabelText("Status"), { target: { value: "sent" } });
    expect(await screen.findByText("No campaigns match")).toBeTruthy();
    expect(screen.queryByText("No campaigns yet")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("Spring sale")).toBeTruthy();
    expect((screen.getByLabelText("Status") as HTMLSelectElement).value).toBe("");
    expect(list).toHaveBeenLastCalledWith(undefined, {});
  });
});
