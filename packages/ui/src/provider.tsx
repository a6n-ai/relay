import type { RelayClient } from "@relay/sdk";
import { createContext, useContext, type ReactNode } from "react";

const Context = createContext<RelayClient | null>(null);

export function RelayProvider({ client, children }: { client: RelayClient; children: ReactNode }) {
  return <Context.Provider value={client}>{children}</Context.Provider>;
}

export function useRelay(): RelayClient {
  const client = useContext(Context);
  if (!client) throw new Error("useRelay must be used inside a RelayProvider");
  return client;
}
