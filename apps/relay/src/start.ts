import { isNotFound, isRedirect } from "@tanstack/react-router";
import { createMiddleware, createStart } from "@tanstack/react-start";
import { shownWorkspace } from "./components/lib/tab-workspace";
import { failureOf, logFailure } from "./core/log";
import { SHOWN_WORKSPACE } from "./shared/headers";

// Every server function runs inside this, so every failure is logged once with the function's name: 4xx as a warning, 5xx as an error.
const logFailures = createMiddleware({ type: "function" }).server(async ({ next, serverFnMeta }) => {
  try {
    return await next();
  } catch (err) {
    if (!isRedirect(err) && !isNotFound(err)) {
      const failure = failureOf(err);
      logFailure(serverFnMeta.name, failure?.status ?? 500, failure?.cause ?? err);
    }
    throw err;
  }
});

// Names the workspace the tab shows, so a save from a tab left behind by a switch is refused (see requireActor).
const nameWorkspace = createMiddleware({ type: "function" }).client(({ next }) => {
  const id = shownWorkspace();
  return next(id ? { headers: { [SHOWN_WORKSPACE]: id } } : undefined);
});

export const startInstance = createStart(() => ({ functionMiddleware: [nameWorkspace, logFailures] }));
