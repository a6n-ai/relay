// A browser that has signed in, or set the password from the mail, counts its attempts on its own, so a stranger
// who fills the shared per-address limit cannot lock its owner out. It is still limited, with the same numbers.
import { and, eq } from "drizzle-orm";
import { toHex } from "../core/crypto";
import { securityDb } from "../db/security/client";
import { account, user } from "../db/security/schema";
import type { Env } from "../env";
import { newId } from "../shared/ids";
import type { HookCtx } from "./hooks/types";

export const KNOWN_COOKIE = "relay.known";

const MAX_AGE_S = 90 * 24 * 60 * 60;

// Built from the person and their stored password hash, so changing the password ends every earlier pass.
// People who sign in by code or Google have no hash and still get one.
async function personMark(env: Env, email: string): Promise<string | null> {
  const [row] = await securityDb(env)
    .select({ id: user.id, password: account.password })
    .from(user)
    .leftJoin(account, and(eq(account.userId, user.id), eq(account.providerId, "credential")))
    .where(eq(user.email, email));
  if (!row) return null;
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${row.id} ${row.password ?? ""}`))));
}

/** The cookie value. The caller signs it. */
export async function issuePass(env: Env, email: string, now = Date.now()): Promise<string | null> {
  const mark = await personMark(env, email);
  return mark && `${mark}.${now}.${newId("dev")}`;
}

/** The device named by an already signature-checked pass, or null if it is not this person's current one. */
export async function deviceFor(env: Env, email: string, pass: string, now = Date.now()): Promise<string | null> {
  const [mark, issued, device] = pass.split(".");
  if (!device || !(now - Number(issued) < MAX_AGE_S * 1000)) return null;
  return mark === (await personMark(env, email)) ? device : null;
}

/** After a request that proved who is at this browser. `resetEmail` is set by a password reset in this request. */
export async function rememberBrowser(env: Env, ctx: HookCtx, resetEmail: string): Promise<void> {
  // Best effort: the person has already signed in, so a failure here must not turn that into an error.
  try {
    // An explicit list: impersonation also makes a session, and the admin has not proved they are that person.
    const signsIn = ctx.path.startsWith("/sign-in/") || ctx.path.startsWith("/callback/") || ctx.path === "/change-password";
    const proved = signsIn ? ctx.context.newSession?.user.email : ctx.path === "/reset-password" ? resetEmail : "";
    const pass = proved ? await issuePass(env, proved) : null;
    if (!pass) return;
    await ctx.setSignedCookie(KNOWN_COOKIE, pass, ctx.context.secret, {
      httpOnly: true,
      secure: env.BETTER_AUTH_URL.startsWith("https://"),
      sameSite: "lax",
      path: "/api/auth",
      maxAge: MAX_AGE_S,
    });
  } catch (error) {
    // The name only: a database error message carries the query parameters, here the address.
    console.error(`remember browser failed: ${error instanceof Error ? error.name : "unknown"}`);
  }
}
