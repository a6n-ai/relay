import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationBell, filterItems, timeAgo, type FeedItem } from "./notification-bell";

afterEach(cleanup);

const item = (over: Partial<FeedItem>): FeedItem => ({ publicId: "n1", event: "order_created", title: "Order placed", body: "Thanks", href: null, readAt: null, createdAt: Date.now(), ...over });

describe("NotificationBell", () => {
  it("bell_renders_and_marks_read: shows the unread badge, lists rows, and marks one read through the endpoint", async () => {
    const fetchMock = vi.fn(async () => Response.json({ items: [], unread: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    const initial = { items: [item({}), item({ publicId: "n2", title: "Paid", readAt: 1 })], unread: 1 };
    render(<NotificationBell initial={initial} endpoint="/api/notifications" />);

    expect(screen.getByLabelText("Notifications").textContent).toBe("1");
    fireEvent.click(screen.getByLabelText("Notifications"));
    fireEvent.click(await screen.findByText("Order placed"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/notifications", expect.objectContaining({ method: "POST", body: JSON.stringify({ publicIds: ["n1"] }) })));
  });

  it("an already-read row does not call the endpoint", async () => {
    const fetchMock = vi.fn(async () => Response.json({ items: [], unread: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<NotificationBell initial={{ items: [item({ readAt: 1 })], unread: 0 }} />);
    fireEvent.click(screen.getByLabelText("Notifications"));
    fireEvent.click(await screen.findByText("Order placed"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("an empty feed says so", async () => {
    render(<NotificationBell initial={{ items: [], unread: 0 }} />);
    fireEvent.click(screen.getByLabelText("Notifications"));
    expect(await screen.findByText("You're all caught up.")).toBeTruthy();
  });
});

describe("helpers", () => {
  it("filters by tab and category", () => {
    const items = [item({ publicId: "a", event: "x" }), item({ publicId: "b", event: "y", readAt: 5 })];
    expect(filterItems(items, "unread").map((n) => n.publicId)).toEqual(["a"]);
    expect(filterItems(items, "y", (n) => n.event ?? "").map((n) => n.publicId)).toEqual(["b"]);
    expect(filterItems(items, "all")).toHaveLength(2);
  });
  it("timeAgo", () => {
    expect(timeAgo(0, 30_000)).toBe("30s");
    expect(timeAgo(0, 5 * 60_000)).toBe("5m");
    expect(timeAgo(0, 3 * 3_600_000)).toBe("3h");
    expect(timeAgo(0, 2 * 86_400_000)).toBe("2d");
  });
});
