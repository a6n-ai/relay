import { localStore } from "@foundry/ui/safe-storage";

export type View = "list" | "grid";
const key = (route: string) => `relay-view:${route}`;

export const viewPref = {
  read(route: string, fallback: View = "list"): View {
    const stored = localStore.get(key(route));
    return stored === "grid" || stored === "list" ? stored : fallback;
  },
  write(route: string, v: View) {
    localStore.set(key(route), v);
  },
};
