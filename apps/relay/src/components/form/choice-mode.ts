export type ChoiceModeName = "select" | "combobox";

// 8 is where scanning a list gets slower than typing to find the row.
export function choiceMode(count: number, opts: { people?: boolean } = {}): ChoiceModeName {
  return opts.people || count >= 8 ? "combobox" : "select";
}
