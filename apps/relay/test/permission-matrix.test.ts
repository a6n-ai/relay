import { ownerAc, adminAc, memberAc } from "better-auth/plugins/organization/access";
import { describe, expect, it } from "vitest";
import { orgRoles } from "../src/auth/permissions";
import { ORG_PERMISSIONS, allows, canGrant, grantsFor, type Grants, type Permission } from "../src/shared/permissions";
import { resolveGrants } from "../src/auth/role-grants";
import { ORG_ROLES } from "../src/shared/roles";

describe("permission table", () => {
  it("answers like the better-auth role for every role, resource and action", () => {
    for (const role of ORG_ROLES) {
      for (const [resource, actions] of Object.entries(ORG_PERMISSIONS)) {
        for (const action of Object.keys(actions)) {
          const need = { [resource]: [action] };
          expect(allows(grantsFor([role]), need as Permission), `${role} ${resource}:${action}`).toBe(
            orgRoles[role].authorize(need).success,
          );
        }
      }
    }
  });

  it("keeps better-auth's own owner, admin and member defaults for its built-in resources", () => {
    const builtin = { owner: ownerAc, admin: adminAc, member: memberAc } as const;
    for (const [role, ac] of Object.entries(builtin)) {
      for (const [resource, actions] of Object.entries(ac.statements)) {
        for (const action of actions as string[]) {
          expect(allows(grantsFor([role as "owner"]), { [resource]: [action] } as Permission), `${role} ${resource}:${action}`).toBe(true);
        }
      }
    }
    for (const resource of ["organization", "member", "invitation", "team", "ac"] as const) {
      for (const action of Object.keys(ORG_PERMISSIONS[resource])) {
        const held = ORG_ROLES.filter((r) => allows(grantsFor([r]), { [resource]: [action] } as Permission));
        const expected = Object.entries(builtin)
          .filter(([, ac]) => (ac.statements as Record<string, readonly string[]>)[resource]?.includes(action))
          .map(([r]) => r);
        expect(held, `${resource}:${action}`).toEqual(expected);
      }
    }
  });

  it("needs every listed action and a resource that exists", () => {
    expect(allows(grantsFor(["member"]), { campaign: ["read", "write"] })).toBe(false);
    expect(allows(grantsFor(["member", "admin"]), { campaign: ["read", "write"] })).toBe(true);
    expect(allows(grantsFor(["owner"]), { nope: ["read"] } as never)).toBe(false);
  });
});

// The preview only reads (POST carries the id).
const EXEMPT = new Set(["domainDeletePreview"]);

const fnsFiles = import.meta.glob("../src/console/*.fns.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("every POST server function is a write", () => {
  const cases = Object.entries(fnsFiles).flatMap(([path, src]) => {
    const writeNames = [...src.matchAll(/const (\w+) = WRITE\(/g)].map((m) => m[1]);
    const parts = src.split(/(?=createServerFn\()/).slice(1);
    return parts
      .filter((p) => /createServerFn\(\{ method: "POST" \}\)/.test(p))
      .map((p) => {
        const name = /export const (\w+)/.exec(src.slice(Math.max(0, src.indexOf(p) - 80), src.indexOf(p)))?.[1] ?? p.slice(0, 40);
        const guarded =
          /\bWRITE\(/.test(p) ||
          writeNames.some((n) => new RegExp(`\\b${n}\\b`).test(p)) ||
          /\brunAdmin\((?![^;]*write:\s*false)/.test(p) ||
          /\buserSession\(\{ write: true \}\)/.test(p) ||
          /\bassertSameOrigin\(/.test(p) ||
          EXEMPT.has(name);
        return [`${path.split("/").pop()} ${name}`, guarded] as const;
      });
  });

  it("finds the POST handlers", () => {
    expect(cases.length).toBeGreaterThan(40);
  });

  it.each(cases)("%s", (_name, guarded) => {
    expect(guarded).toBe(true);
  });
});

describe("resolved grants", () => {
  it("ignores unknown role names", () => {
    expect(resolveGrants("member,gone", [])).toEqual(grantsFor(["member"]));
  });

  it("a db row named like a built-in extends it", () => {
    const g = resolveGrants("member", [{ role: "member", permission: '{"campaign":["send"]}' }]);
    expect(allows(g, { campaign: ["send"] })).toBe(true);
    expect(allows(g, { campaign: ["read"] })).toBe(true);
  });

  it("canGrant checks each action alone", () => {
    const g: Grants = [{ campaign: ["read"] }, { segment: ["write"] }];
    expect(canGrant(g, { campaign: ["read"], segment: ["write"] })).toBe(true);
    expect(allows(g, { campaign: ["read"], segment: ["write"] })).toBe(false);
  });
});
