import { fetchLists } from "../../console/lists.fns";

export async function findListApp(apps: { id: string }[], listId: string): Promise<string | null> {
  for (const app of apps) {
    const lists = await fetchLists({ data: { appId: app.id } });
    if (lists && !("missing" in lists) && lists.some((l) => l.id === listId)) return app.id;
  }
  return null;
}
