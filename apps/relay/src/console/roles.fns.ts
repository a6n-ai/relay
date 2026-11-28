import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { read, run } from "./guard";
import { WRITE } from "./needs";
import { createRole, deleteRole, listRoles, updateRole } from "../services/roles";
import { roleInput, statements, validate } from "./schemas";
import { id } from "../services/schemas";

export const fetchRoles = createServerFn({ method: "GET" }).handler(() => read({ permission: { ac: ["read"] } }, (p) => listRoles(env, p)));

export const createRoleFn = createServerFn({ method: "POST" })
  .validator(validate(roleInput))
  .handler(({ data }) => run(WRITE("ac", "create"), (p) => createRole(env, p, getRequestHeaders(), data)));

export const updateRoleFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id, statements: statements.refine((s) => Object.keys(s).length > 0) })))
  .handler(({ data }) => run(WRITE("ac", "update"), (p) => updateRole(env, p, getRequestHeaders(), data)));

export const deleteRoleFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(WRITE("ac", "delete"), (p) => deleteRole(env, p, getRequestHeaders(), data.id)));
