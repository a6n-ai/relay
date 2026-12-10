import { RelayError, createRelayClient, type RelayClient } from "@relay/sdk";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRelayAction, useRelayQuery } from "./hooks";
import { RelayProvider, useRelay } from "./provider";

afterEach(cleanup);

const client = createRelayClient({ token: ["fake", "token"].join("-") });
const wrapper = ({ children }: { children: ReactNode }) => <RelayProvider client={client}>{children}</RelayProvider>;

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe("useRelay", () => {
  it("throws outside a provider", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => renderHook(() => useRelay())).toThrow(/RelayProvider/);
    spy.mockRestore();
  });

  it("returns the client inside a provider", () => {
    const { result } = renderHook(() => useRelay(), { wrapper });
    expect(result.current).toBe(client);
  });
});

describe("useRelayQuery", () => {
  it("loads data with the client", async () => {
    const load = vi.fn(async (c: RelayClient) => (c === client ? "hello" : "wrong"));
    const { result } = renderHook(() => useRelayQuery(["a"], load), { wrapper });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.data).toBe("hello"));
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeUndefined();
  });

  it("exposes a failure as a RelayError", async () => {
    const { result } = renderHook(() => useRelayQuery(["a"], async () => Promise.reject(new RelayError("nope", 403))), { wrapper });
    await waitFor(() => expect(result.current.error).toBeInstanceOf(RelayError));
    expect(result.current.error?.status).toBe(403);
    expect(result.current.loading).toBe(false);
  });

  it("wraps a non-RelayError failure", async () => {
    const { result } = renderHook(() => useRelayQuery(["a"], async () => Promise.reject(new Error("boom"))), { wrapper });
    await waitFor(() => expect(result.current.error).toBeInstanceOf(RelayError));
    expect(result.current.error?.message).toBe("boom");
  });

  it("reloads when the key changes and clears the old data", async () => {
    const { result, rerender } = renderHook(({ k }: { k: string }) => useRelayQuery([k], async () => `data-${k}`), { wrapper, initialProps: { k: "one" } });
    await waitFor(() => expect(result.current.data).toBe("data-one"));
    rerender({ k: "two" });
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.data).toBe("data-two"));
  });

  it("ignores a stale response resolved after a newer one", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const { result, rerender } = renderHook(({ k }: { k: string }) => useRelayQuery([k], () => (k === "one" ? first.promise : second.promise)), {
      wrapper,
      initialProps: { k: "one" },
    });
    rerender({ k: "two" });
    await act(async () => second.resolve("new"));
    await waitFor(() => expect(result.current.data).toBe("new"));
    await act(async () => first.resolve("old"));
    expect(result.current.data).toBe("new");
  });

  it("reload() refetches and keeps the data while it does", async () => {
    let n = 0;
    const { result } = renderHook(() => useRelayQuery(["a"], async () => ++n), { wrapper });
    await waitFor(() => expect(result.current.data).toBe(1));
    act(() => result.current.reload());
    expect(result.current.data).toBe(1);
    await waitFor(() => expect(result.current.data).toBe(2));
  });

  it("sets no state after unmount", async () => {
    const d = deferred<string>();
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { unmount } = renderHook(() => useRelayQuery(["a"], () => d.promise), { wrapper });
    unmount();
    await act(async () => d.resolve("late"));
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("useRelayAction", () => {
  it("toggles pending and returns the result", async () => {
    const d = deferred<string>();
    const { result } = renderHook(() => useRelayAction(async (_c: RelayClient, n: number) => d.promise.then((v) => `${v}${n}`)), { wrapper });
    expect(result.current.pending).toBe(false);
    let out: string | undefined;
    let p!: Promise<string | undefined>;
    act(() => {
      p = result.current.run(7);
    });
    expect(result.current.pending).toBe(true);
    await act(async () => {
      d.resolve("ok");
      out = await p;
    });
    expect(out).toBe("ok7");
    expect(result.current.pending).toBe(false);
  });

  it("captures the error without throwing", async () => {
    const { result } = renderHook(() => useRelayAction(async () => Promise.reject(new RelayError("bad", 400))), { wrapper });
    let out: unknown = "unset";
    await act(async () => {
      out = await result.current.run();
    });
    expect(out).toBeUndefined();
    expect(result.current.error?.message).toBe("bad");
    expect(result.current.pending).toBe(false);
  });

  it("clears the previous error on the next run", async () => {
    let fail = true;
    const { result } = renderHook(() => useRelayAction(async () => (fail ? Promise.reject(new RelayError("bad", 400)) : "fine")), { wrapper });
    await act(async () => void (await result.current.run()));
    expect(result.current.error).toBeDefined();
    fail = false;
    await act(async () => void (await result.current.run()));
    expect(result.current.error).toBeUndefined();
  });
});
