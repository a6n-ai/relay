import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { checkPage, listPages, openPage, publishPage, resetPage, savePage } from "../services/pages";
import { emailValue, id } from "../services/schemas";
import { PAGE_KINDS } from "../shared/pages";
import { read, run } from "./guard";
import { READ, WRITE } from "./needs";
import { validate } from "./schemas";

const VIEW = READ("campaign", "read");
const EDIT = WRITE("campaign", "write");
const page = z.object({ appId: id, kind: z.enum(PAGE_KINDS) });
const revised = page.extend({ rev: z.number().int().nonnegative() });

export const fetchPages = createServerFn({ method: "GET" })
  .validator(validate(z.object({ appId: id })))
  .handler(({ data }) => read(VIEW, (p) => listPages(env, p, data.appId)));

export const openPageFn = createServerFn({ method: "GET" })
  .validator(validate(page))
  .handler(({ data }) => read(VIEW, (p) => openPage(env, p, data.appId, data.kind)));

export const checkPageFn = createServerFn({ method: "GET" })
  .validator(validate(page))
  .handler(({ data }) => read(VIEW, (p) => checkPage(env, p, data.appId, data.kind)));

export const savePageFn = createServerFn({ method: "POST" })
  .validator(validate(revised.extend({ content: emailValue.shape.content })))
  .handler(({ data }) => run(EDIT, (p) => savePage(env, p, data.appId, data.kind, data)));

export const publishPageFn = createServerFn({ method: "POST" })
  .validator(validate(revised))
  .handler(({ data }) => run(EDIT, (p) => publishPage(env, p, data.appId, data.kind, data.rev)));

export const resetPageFn = createServerFn({ method: "POST" })
  .validator(validate(revised))
  .handler(({ data }) => run(EDIT, (p) => resetPage(env, p, data.appId, data.kind, data.rev)));
