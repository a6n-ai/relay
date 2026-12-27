import { clientFor } from "../do/client";
import type { Env } from "../env";
import type { PageKind } from "../shared/pages";
import type { PreferenceChange, PreferenceView } from "../shared/topics";

// Callers hold a signed unsubscribe token, which is the permission: there is no signed-in user here.

async function orNull<T>(what: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (err) {
    console.error(`unsubscribe page could not read ${what}`, err instanceof Error ? err.message : "unknown");
    return null;
  }
}

/** Null when the choices cannot be read, and the page then offers the plain way out. */
export function readPreferences(env: Env, workspaceId: string, messageId: string): Promise<PreferenceView | null> {
  return orNull("the choices", () => clientFor(env, workspaceId).preferences(workspaceId, messageId));
}

/** The app's own page, or null when it has none or it cannot be read: Relay's page is shown then. */
export function readPublishedPage(env: Env, workspaceId: string, messageId: string, kind: PageKind): Promise<string | null> {
  return orNull("the app's page", () => clientFor(env, workspaceId).publishedPage(workspaceId, messageId, kind));
}

export function changePreferences(env: Env, workspaceId: string, messageId: string, change: PreferenceChange): Promise<void> {
  return clientFor(env, workspaceId).setPreferences(workspaceId, messageId, change);
}

export function undoLastPreference(env: Env, workspaceId: string, messageId: string): Promise<boolean> {
  return clientFor(env, workspaceId).undoPreferences(workspaceId, messageId);
}
