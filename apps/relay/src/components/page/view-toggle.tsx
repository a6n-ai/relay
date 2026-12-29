import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import LayoutGrid from "lucide-react/icons/layout-grid";
import List from "lucide-react/icons/list";
import { type View, viewPref } from "./view-pref";

export function ViewToggle({ route, value, onChange }: { route: string; value: View; onChange: (v: View) => void }) {
  return (
    <SegmentedControl
      label="View"
      size="sm"
      value={value}
      onChange={(v) => {
        if (v !== "list" && v !== "grid") return;
        viewPref.write(route, v);
        onChange(v);
      }}
    >
      <SegmentedControlItem value="list" label="List view" isLabelHidden icon={<List className="size-4" />} />
      <SegmentedControlItem value="grid" label="Grid view" isLabelHidden icon={<LayoutGrid className="size-4" />} />
    </SegmentedControl>
  );
}
