import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { SES_REGION_IDS } from "../shared/regions";
import { read, run } from "./guard";
import { READ, WRITE } from "./needs";
import { deleteDomain, previewDomainDelete } from "../services/domain-delete";
import {
  addAddress,
  addDomain,
  checkBounceName,
  checkDomain,
  openDomain,
  listAddresses,
  listDomainChoices, listDomains,
  moveAddress,
  releaseDomain,
  removeAddress,
  setBounceDomain,
  setDomainProtected,
  updateAddress,
} from "../services/domains";
import { closePersonalMailbox, giveMailbox, listPersonalMailboxes, removePersonalMailbox, renamePersonalMailbox, reopenPersonalMailbox } from "../services/personal-mailboxes";
import { displayName, replyTo, requiredName, validate } from "./schemas";
import { id } from "../services/schemas";
import { emailSchema } from "../shared/schemas";

// Members never see Domains: reading it takes the same permission as editing it.
const VIEW = READ("sending", "write");
const EDIT = WRITE("sending", "write");

// Null means the role cannot read sending domains (billing): the page shows a denied state instead of an error.
export const fetchDomains = createServerFn({ method: "GET" }).handler(() => read(VIEW, (p) => listDomains(env, p)));

export const openDomainFn = createServerFn({ method: "GET" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => read(VIEW, (p) => openDomain(env, p, data.id)));

export const fetchDomainChoices = createServerFn({ method: "GET" }).handler(() => read(VIEW, (p) => listDomainChoices(env, p)));

export const fetchAddresses = createServerFn({ method: "GET" }).handler(() => read(VIEW, (p) => listAddresses(env, p)));

export const addDomainFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ domain: z.string().min(1).max(253), sesRegion: z.enum(SES_REGION_IDS).optional(), bounceName: z.string().min(1).max(63).optional() })))
  .handler(({ data }) => run(EDIT, (p) => addDomain(env, p, data)));

export const checkDomainFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(EDIT, (p) => checkDomain(env, p, data.id)));

export const checkBounceNameFn = createServerFn({ method: "GET" })
  .validator(validate(z.object({ id, name: z.string().min(1).max(63) })))
  .handler(({ data }) => run(VIEW, (p) => checkBounceName(env, p, data.id, data.name)));

export const setBounceDomainFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id, name: z.string().min(1).max(63) })))
  .handler(({ data }) => run(EDIT, (p) => setBounceDomain(env, p, data.id, data.name)));

export const releaseDomainFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(EDIT, (p) => releaseDomain(env, p, data.id)));

export const setDomainProtectedFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id, protected: z.boolean() })))
  .handler(({ data }) => run(EDIT, (p) => setDomainProtected(env, p, data.id, data.protected)));

export const domainDeletePreview = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(EDIT, (p) => previewDomainDelete(env, p, data.id)));

export const deleteDomainFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id, confirm: z.string().trim().min(1).max(253), deleteHistory: z.boolean() })))
  .handler(({ data }) => run(EDIT, (p) => deleteDomain(env, p, data.id, { confirm: data.confirm, deleteHistory: data.deleteHistory })));

export const addAddressFn = createServerFn({ method: "POST" })
  .validator(
    validate(
      z.object({
        appId: id,
        email: z.string().trim().min(3).max(254),
        kind: z.enum(["inbox", "sender", "both"]),
        displayName,
        replyTo,
      }),
    ),
  )
  .handler(({ data }) => run(EDIT, (p) => addAddress(env, p, data)));

export const updateAddressFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id, displayName: displayName.nullable(), replyTo })))
  .handler(({ data }) => {
    const { id: addressId, ...patch } = data;
    return run(EDIT, (p) => updateAddress(env, p, addressId, patch));
  });

export const moveAddressFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id, toAppId: id })))
  .handler(({ data }) => run(EDIT, (p) => moveAddress(env, p, data.id, data.toAppId)));

export const removeAddressFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(EDIT, (p) => removeAddress(env, p, data.id)));

const MANAGE = WRITE("mailbox", "manage");

export const fetchPersonalMailboxes = createServerFn({ method: "GET" }).handler(() => read(READ("mailbox", "manage"), (p) => listPersonalMailboxes(env, p)));

export const giveMailboxFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ memberId: id, email: emailSchema, appId: id })))
  .handler(({ data }) => run(MANAGE, (p) => giveMailbox(env, p, data)));

export const closePersonalMailboxFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(MANAGE, (p) => closePersonalMailbox(env, p, data.id)));

export const reopenPersonalMailboxFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(MANAGE, (p) => reopenPersonalMailbox(env, p, data.id)));

export const renamePersonalMailboxFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id, displayName: requiredName })))
  .handler(({ data }) => run(MANAGE, (p) => renamePersonalMailbox(env, p, data.id, data.displayName)));

export const removePersonalMailboxFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(MANAGE, (p) => removePersonalMailbox(env, p, data.id)));
