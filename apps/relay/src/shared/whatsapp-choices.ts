import { z } from "zod";

// Messages the customer answers with a tap. The limits are Meta's.
export const CHOICE_LIMITS = {
  header: 60, body: 1024, listBody: 4096, footer: 60, button: 20, buttons: 3, sections: 10, rows: 10, row: 24, description: 72, url: 2000,
} as const;

const words = (max: number) => z.string().trim().min(1).max(max);
const distinct = (values: string[]) => new Set(values).size === values.length;

const textHeader = z.object({ text: words(CHOICE_LIMITS.header) });
const footer = words(CHOICE_LIMITS.footer).optional();
const rowSchema = z.object({ id: words(200), title: words(CHOICE_LIMITS.row), description: words(CHOICE_LIMITS.description).optional() });

export const buttonsSchema = z.object({
  body: words(CHOICE_LIMITS.body),
  // A file is a photo, video or document from an upload.
  header: z.union([textHeader, z.object({ mediaId: z.string().regex(/^wup_[\w-]{1,64}$/) })]).optional(),
  footer,
  options: z
    .array(z.object({ id: words(256), title: words(CHOICE_LIMITS.button) }))
    .min(1)
    .max(CHOICE_LIMITS.buttons)
    .refine((o) => distinct(o.map((b) => b.title)), "Give every button its own text.")
    .refine((o) => distinct(o.map((b) => b.id)), "Give every button its own id."),
});

export const listSchema = z.object({
  body: words(CHOICE_LIMITS.listBody),
  header: textHeader.optional(),
  footer,
  // The button that opens the list.
  button: words(CHOICE_LIMITS.button),
  sections: z
    .array(z.object({ title: words(CHOICE_LIMITS.row), rows: z.array(rowSchema).min(1) }))
    .min(1)
    .max(CHOICE_LIMITS.sections)
    .refine((s) => s.flatMap((x) => x.rows).length <= CHOICE_LIMITS.rows, "A list can have 10 rows in all.")
    .refine((s) => distinct(s.flatMap((x) => x.rows.map((r) => r.id))), "Give every row its own id."),
});

export const linkSchema = z.object({
  body: words(CHOICE_LIMITS.body),
  header: textHeader.optional(),
  footer,
  button: words(CHOICE_LIMITS.button),
  url: z.url({ protocol: /^https?$/, error: "Button links start with https://." }).max(CHOICE_LIMITS.url),
});

export const locationRequestSchema = z.object({ body: words(CHOICE_LIMITS.body) });

export type ButtonsMessage = z.output<typeof buttonsSchema>;
export type ListMessage = z.output<typeof listSchema>;
export type LinkMessage = z.output<typeof linkSchema>;
