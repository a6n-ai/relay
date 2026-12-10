import { RelayError, type Page, type RelayClient } from "@relay/sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRelay } from "./provider";

const asRelayError = (e: unknown): RelayError => (e instanceof RelayError ? e : new RelayError(e instanceof Error ? e.message : "Request failed", 0));

type QueryState<T> = { data?: T; error?: RelayError; loading: boolean };

// A new key clears the data; reload() keeps it on screen while the refetch runs.
export function useRelayQuery<T>(key: unknown[], load: (c: RelayClient) => Promise<T>): QueryState<T> & { reload(): void } {
  const client = useRelay();
  const loadRef = useRef(load);
  loadRef.current = load;
  const [state, setState] = useState<QueryState<T>>({ loading: true });
  const [tick, setTick] = useState(0);
  const keyText = JSON.stringify(key);
  const lastKey = useRef(keyText);

  useEffect(() => {
    let live = true;
    const fresh = lastKey.current !== keyText;
    lastKey.current = keyText;
    setState((s) => ({ data: fresh ? undefined : s.data, loading: true }));
    loadRef.current(client).then(
      (data) => live && setState({ data, loading: false }),
      (e: unknown) => live && setState({ error: asRelayError(e), loading: false }),
    );
    return () => {
      live = false;
    };
  }, [client, keyText, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

export function useRelayAction<A extends unknown[], R>(
  run: (c: RelayClient, ...a: A) => Promise<R>,
): { run(...a: A): Promise<R | undefined>; pending: boolean; error?: RelayError } {
  const client = useRelay();
  const runRef = useRef(run);
  runRef.current = run;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [state, setState] = useState<{ pending: boolean; error?: RelayError }>({ pending: false });

  const exec = useCallback(
    async (...a: A): Promise<R | undefined> => {
      setState({ pending: true });
      try {
        const out = await runRef.current(client, ...a);
        if (mounted.current) setState({ pending: false });
        return out;
      } catch (e) {
        if (mounted.current) setState({ pending: false, error: asRelayError(e) });
        return undefined;
      }
    },
    [client],
  );
  return { run: exec, ...state };
}

// First page by key, then "load more" pages appended; pages loaded for another key are dropped.
export function usePagedQuery<T>(key: unknown[], load: (c: RelayClient, cursor?: string) => Promise<Page<T>>) {
  const first = useRelayQuery<Page<T>>(key, (c) => load(c));
  const [loaded, setLoaded] = useState<{ base: Page<T>; rows: T[]; next: string | null } | null>(null);
  const more = useRelayAction((c, cursor: string) => load(c, cursor));
  // Extra pages belong to the exact first page they followed, so a new key or a reload starts clean.
  const extra = loaded && loaded.base === first.data ? loaded : null;
  const next = extra ? extra.next : (first.data?.nextCursor ?? null);

  const loadMore = async () => {
    if (!next) return;
    const base = first.data;
    const page = await more.run(next);
    if (page && base) setLoaded({ base, rows: [...(extra?.rows ?? []), ...page.data], next: page.nextCursor });
  };
  const reload = () => {
    setLoaded(null);
    first.reload();
  };
  return {
    rows: [...(first.data?.data ?? []), ...(extra?.rows ?? [])],
    hasMore: next !== null,
    loading: first.loading && !first.data,
    error: first.error,
    reload,
    loadMore,
    loadingMore: more.pending,
    moreError: more.error,
  };
}
