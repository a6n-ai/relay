import { RelayError, type CampaignSummary, type RelayClient } from "@relay/sdk";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Campaigns } from "./campaigns";
import { RelayProvider } from "./provider";

afterEach(cleanup);

const campaign = (over: Partial<CampaignSummary> = {}): CampaignSummary => ({
  id: "c1",
  appId: "a1",
  name: "Spring sale",
  status: "draft",
  fromEmail: null,
  subject: "Hi",
  listIds: [],
  audienceKind: "lists",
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
    expect(screen.getByText("Paused")).toBeTruthy();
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
    expect(list).toHaveBeenLastCalledWith("n1");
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
});
