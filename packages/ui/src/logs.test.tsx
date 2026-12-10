import { RelayError, type Message, type MessageSummary, type RelayClient } from "@relay/sdk";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Logs } from "./logs";
import { RelayProvider } from "./provider";

afterEach(cleanup);

const row = (over: Partial<MessageSummary> = {}): MessageSummary => ({
  id: "m1",
  appId: "a1",
  direction: "out",
  status: "sent",
  fromEmail: "hello@shop.test",
  toEmail: "ana@mail.test",
  subject: "Your order",
  error: null,
  createdAt: Date.now() - 2 * 3_600_000,
  sentAt: Date.now() - 2 * 3_600_000,
  ...over,
});

function setup(messages: { list: ReturnType<typeof vi.fn>; get?: ReturnType<typeof vi.fn> }) {
  const client = { messages: { get: vi.fn(), ...messages } } as unknown as RelayClient;
  render(
    <RelayProvider client={client}>
      <Logs />
    </RelayProvider>,
  );
  return messages;
}

describe("Logs", () => {
  it("renders sender, recipient, subject, status and time", async () => {
    setup({ list: vi.fn().mockResolvedValue({ data: [row()], nextCursor: null }) });
    expect(await screen.findByText("hello@shop.test")).toBeTruthy();
    expect(screen.getByText("ana@mail.test")).toBeTruthy();
    expect(screen.getByText("Your order")).toBeTruthy();
    expect(within(screen.getByRole("table")).getByText("Sent")).toBeTruthy();
    expect(screen.getByText("2h ago")).toBeTruthy();
  });

  it("filters by status and by email", async () => {
    const { list } = setup({ list: vi.fn().mockResolvedValue({ data: [row()], nextCursor: null }) });
    await screen.findByText("Your order");
    expect(list).toHaveBeenLastCalledWith({});
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "failed" } });
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ status: "failed" }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: " ana@mail.test " } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ status: "failed", email: "ana@mail.test" }));
  });

  it("drops loaded extra pages when the filter changes and comes back", async () => {
    const list = vi.fn(async (q: { status?: string; cursor?: string }) => {
      if (q.cursor) return { data: [row({ id: "old-p2", subject: "Old page two" })], nextCursor: null };
      if (q.status === "failed") return { data: [row({ id: "f1", subject: "Failed one" })], nextCursor: null };
      return { data: [row({ id: "p1", subject: "Fresh page one" })], nextCursor: "c1" };
    });
    setup({ list });
    await screen.findByText("Fresh page one");
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await screen.findByText("Old page two");
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "failed" } });
    await screen.findByText("Failed one");
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "" } });
    await screen.findByText("Fresh page one");
    expect(screen.queryByText("Old page two")).toBeNull();
    expect(screen.getByRole("button", { name: "Load more" })).toBeTruthy();
  });

  it("loads more with the next cursor", async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce({ data: [row()], nextCursor: "c2" })
      .mockResolvedValueOnce({ data: [row({ id: "m2", subject: "Second page" })], nextCursor: null });
    setup({ list });
    fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Second page")).toBeTruthy();
    expect(list).toHaveBeenLastCalledWith({ cursor: "c2" });
    expect(screen.getByText("Your order")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });

  it("opens the detail of a row", async () => {
    const get = vi.fn().mockResolvedValue({ ...row(), text: "Thanks for ordering", error: null, opens: 3, clicks: 1, attachments: [] } as unknown as Message);
    setup({ list: vi.fn().mockResolvedValue({ data: [row()], nextCursor: null }), get });
    fireEvent.click(await screen.findByRole("button", { name: "Your order" }));
    const panel = await screen.findByRole("region", { name: "Message details" });
    expect(await within(panel).findByText("Thanks for ordering")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("m1");
    fireEvent.click(within(panel).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "Message details" })).toBeNull();
  });

  it("shows an empty state", async () => {
    setup({ list: vi.fn().mockResolvedValue({ data: [], nextCursor: null }) });
    expect(await screen.findByText("No messages found")).toBeTruthy();
  });

  it("shows the access state for a 403", async () => {
    setup({ list: vi.fn().mockRejectedValue(new RelayError("forbidden", 403)) });
    expect(await screen.findByText("You don't have access to this")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("offers a retry for any other error", async () => {
    const list = vi.fn().mockRejectedValueOnce(new RelayError("HTTP 500", 500)).mockResolvedValue({ data: [row()], nextCursor: null });
    setup({ list });
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Your order")).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(2);
  });
});
