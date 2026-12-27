import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { read, orMissing, run } from "./guard";
import { READ, WRITE } from "./needs";
import { validate } from "./schemas";
import { memberInput } from "../shared/schemas";
import { id, segmentInput, segmentPatch } from "../services/schemas";
import {
  addMember,
  createSegment,
  deleteSegment,
  importCsv,
  segmentAppId,
  listSegments,
  listMembers,
  removeMember,
  updateSegment,
} from "../services/segments";
import { CSV_IMPORT_MAX_BYTES } from "../shared/limits";

const VIEW = READ("segment", "read");
const EDIT = WRITE("segment", "write");
const IMPORT = WRITE("segment", "import");

// Null means the role cannot see segments or their members: the page shows a denied state instead of an error.
// { missing: true } means the app or segment does not exist or is not visible to this reader.
export const fetchSegments = createServerFn({ method: "GET" })
  .validator(validate(z.object({ appId: id })))
  .handler(({ data }) => read(VIEW, orMissing((p) => listSegments(env, p, data.appId))));

export const fetchSegmentApp = createServerFn({ method: "GET" })
  .validator(validate(z.object({ segmentId: id })))
  .handler(({ data }) => read(VIEW, orMissing((p) => segmentAppId(env, p, data.segmentId))));

export const fetchSegmentMembers = createServerFn({ method: "GET" })
  .validator(validate(z.object({ segmentId: id, cursor: z.string().max(254).optional() })))
  .handler(({ data }) => read(VIEW, orMissing((p) => listMembers(env, p, data.segmentId, data.cursor))));

export const createSegmentFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ appId: id, segment: segmentInput })))
  .handler(({ data }) => run(EDIT, (p) => createSegment(env, p, data.appId, data.segment)));

export const updateSegmentFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id, patch: segmentPatch })))
  .handler(({ data }) => run(EDIT, (p) => updateSegment(env, p, data.id, data.patch)));

export const deleteSegmentFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(EDIT, (p) => deleteSegment(env, p, data.id)));

export const addMemberFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ segmentId: id, member: memberInput, whatsappAgreed: z.boolean().optional() })))
  // The date is the server's: a browser clock that runs ahead would be refused as the future.
  .handler(({ data }) => run(EDIT, (p) => addMember(env, p, data.segmentId, { ...data.member, whatsappConsentAt: data.whatsappAgreed && data.member.phone ? Date.now() : undefined })));

export const importCsvFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ segmentId: id, csv: z.string().max(CSV_IMPORT_MAX_BYTES), whatsappAgreed: z.boolean().optional() })))
  .handler(({ data }) => run(IMPORT, (p) => importCsv(env, p, data)));

export const removeMemberFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ segmentId: id, memberId: id })))
  .handler(({ data }) => run(EDIT, (p) => removeMember(env, p, data.segmentId, data.memberId)));
