import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { read, run } from "./guard";
import { READ, WRITE } from "./needs";
import { validate } from "./schemas";
import { RelayError } from "../shared/errors";
import { emailValue, id, templateInput, templatePatch } from "../services/schemas";
import { uploadImage } from "../services/images";
import { checkTemplate, listTemplateVersions, openTemplateEditor, publishTemplate, restoreTemplateVersion, saveTemplateDraft, testSendTemplate } from "../services/template-editor";
import { createTemplate, deleteTemplate, getTemplate, listTemplates, updateTemplate } from "../services/templates";

const VIEW = READ("template", "read");
const EDIT = WRITE("template", "write");

// Null means the role cannot see templates: the page shows a denied state instead of an error.
export const fetchTemplates = createServerFn({ method: "GET" })
  .validator(validate(z.object({ appId: id, cursor: z.string().max(254).optional() })))
  .handler(({ data }) => read(VIEW, (p) => listTemplates(env, p, data.appId, data.cursor)));

export const fetchTemplate = createServerFn({ method: "GET" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => read(VIEW, (p) => getTemplate(env, p, data.id)));

export const createTemplateFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ appId: id, input: templateInput })))
  .handler(({ data }) => run(EDIT, (p) => createTemplate(env, p, data.appId, data.input)));

export const updateTemplateFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id, patch: templatePatch })))
  .handler(({ data }) => run(EDIT, (p) => updateTemplate(env, p, data.id, data.patch)));

export const deleteTemplateFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(EDIT, (p) => deleteTemplate(env, p, data.id)));

const rev = z.number().int().nonnegative();

export const openTemplateEditorFn = createServerFn({ method: "GET" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => read(VIEW, (p) => openTemplateEditor(env, p, data.id)));

export const saveTemplateDraftFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id, rev, value: emailValue, keep: z.enum(["session", "conversion"]).optional() })))
  .handler(({ data: { id, ...input } }) => run(EDIT, (p) => saveTemplateDraft(env, p, id, input)));

export const publishTemplateFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id, rev, confirmed: z.array(id).max(500) })))
  .handler(({ data: { id, ...input } }) => run(EDIT, (p) => publishTemplate(env, p, id, input)));

export const checkTemplateFn = createServerFn({ method: "GET" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => read(VIEW, (p) => checkTemplate(env, p, data.id)));

export const fetchTemplateVersions = createServerFn({ method: "GET" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => read(VIEW, (p) => listTemplateVersions(env, p, data.id)));

export const testSendTemplateFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(EDIT, (p) => testSendTemplate(env, p, data.id)));

export const restoreTemplateVersionFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id, rev, versionId: id })))
  .handler(({ data: { id, ...input } }) => run(EDIT, (p) => restoreTemplateVersion(env, p, id, input)));

export const uploadImageFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const file = data instanceof FormData ? data.get("file") : null;
    if (!(file instanceof File)) throw new RelayError("not an image");
    return file;
  })
  .handler(({ data }) => run(EDIT, (p) => uploadImage(env, p, data)));
