import { describe, expect, it } from "vitest";

const RAW_COLOUR = /\b(?:bg|text|border|ring|fill|stroke|from|to|via|divide|outline|shadow|accent|decoration)-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone|white|black)\b|#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b|\b(?:rgb|hsl|oklch)a?\(/;

// ui has no vite types; vitest provides glob at runtime.
type Glob = (patterns: string[], opts: object) => Record<string, string>;
const files = (import.meta as unknown as { glob: Glob }).glob(["./**/*.ts", "./**/*.tsx", "!./**/*.test.ts", "!./**/*.test.tsx"], { query: "?raw", import: "default", eager: true });

// The host app supplies the look through its semantic tokens, so no file here may name a colour.
describe("host token styling", () => {
  it("uses no raw colour in any component source", () => {
    expect(Object.keys(files).length).toBeGreaterThan(5);
    expect(Object.keys(files).filter((f) => RAW_COLOUR.test(files[f]!))).toEqual([]);
  });

  it("recognises raw colours", () => {
    for (const bad of ["bg-red-500", "text-blue-600", "border-white", 'className="#fff"', "bg-[#1a2b3c]"]) expect(RAW_COLOUR.test(bad)).toBe(true);
    for (const ok of ["bg-primary", "text-muted-foreground", "border-input", "ring-ring/50", "issue #12345"]) expect(RAW_COLOUR.test(ok)).toBe(false);
  });
});
