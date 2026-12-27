import { useEffect, useRef } from "react";

const PING_MS = 30_000;
// One message changes several times within a moment, so its changes load together.
const GATHER_MS = 300;
const RETRY_MS = 1_000;
const RETRY_MAX_MS = 30_000;

// Calls onChange when anything in the workspace's WhatsApp changed. The server never says what: the page loads what its user may see.
export function useLive(path: string, onChange: () => unknown): void {
  const latest = useRef(onChange);
  latest.current = onChange;

  useEffect(() => {
    let socket: WebSocket | undefined;
    let retry: number | undefined;
    let gather: number | undefined;
    let wait = RETRY_MS;
    let opened = false;
    let answered = true;
    let stale = false;
    let ended = false;

    const changed = () => {
      if (document.visibilityState !== "visible") {
        stale = true;
        return;
      }
      gather ??= window.setTimeout(() => {
        gather = undefined;
        void latest.current();
      }, GATHER_MS);
    };

    const connect = () => {
      window.clearTimeout(retry);
      const ws = new WebSocket(new URL(path, window.location.href.replace(/^http/, "ws")));
      socket = ws;
      ws.onopen = () => {
        answered = true;
        wait = RETRY_MS;
        // Finds what the lost connection missed.
        if (opened) changed();
        opened = true;
      };
      ws.onmessage = (e) => {
        answered = true;
        if (e.data !== "pong") changed();
      };
      ws.onclose = () => {
        if (ended || socket !== ws) return;
        // Spread out, so a deploy does not bring every page back in the same second.
        retry = window.setTimeout(connect, wait * (0.5 + Math.random() / 2));
        wait = Math.min(wait * 2, RETRY_MAX_MS);
      };
    };

    const ping = window.setInterval(() => {
      if (socket?.readyState !== WebSocket.OPEN) return;
      if (answered) {
        answered = false;
        socket.send("ping");
        return;
      }
      // A connection lost without a goodbye can take minutes to report its own close.
      const lost = socket;
      connect();
      lost.close();
    }, PING_MS);
    const onVisible = () => {
      if (document.visibilityState !== "visible" || !stale) return;
      stale = false;
      changed();
    };
    document.addEventListener("visibilitychange", onVisible);
    connect();

    return () => {
      ended = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(ping);
      for (const timer of [retry, gather]) window.clearTimeout(timer);
      socket?.close();
    };
  }, [path]);
}
