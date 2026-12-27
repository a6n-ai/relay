import { createFileRoute } from "@tanstack/react-router";
import { apiRoute, data, json, readJson } from "../../../api/route";
import { memberInput } from "../../../shared/schemas";
import { addMember, listMembers, replaceMembers } from "../../../services/segments";
import { cursorParam, memberSearch, membersReplaceInput } from "../../../services/schemas";

export const Route = createFileRoute("/api/v1/segments/$id/members")({
  server: {
    handlers: {
      GET: apiRoute(async ({ env, p, params, request }) => {
        const page = await listMembers(env, p, params.id, cursorParam(request), memberSearch.parse(new URL(request.url).searchParams.get("q") ?? undefined));
        return json({ data: page.rows, nextCursor: page.nextCursor });
      }),
      PUT: apiRoute(async ({ env, p, params, request }) => {
        const { rows } = membersReplaceInput.parse(await readJson(request));
        return data(await replaceMembers(env, p, params.id, rows));
      }),
      POST: apiRoute(async ({ env, p, params, request }) => {
        const outcome = await addMember(env, p, params.id, memberInput.parse(await readJson(request)));
        return data({ outcome }, outcome === "added" ? 201 : 200);
      }),
    },
  },
});
