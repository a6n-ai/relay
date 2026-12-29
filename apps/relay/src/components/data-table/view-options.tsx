import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Popover } from "@astryxdesign/core/Popover";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Section } from "@astryxdesign/core/Section";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Heading } from "@astryxdesign/core/Text";
import ChevronDown from "lucide-react/icons/chevron-down";
import Columns3 from "lucide-react/icons/columns-3";
import Pin from "lucide-react/icons/pin";
import TableIcon from "lucide-react/icons/table";
import GroupRows from "lucide-react/icons/table-2";
import { useId, useState } from "react";
import { ColumnsPanel } from "./columns-panel";
import { styles } from "./styles";
import type { Density, StickyEdge, ViewState } from "./types";

type SectionKey = "columns" | "density" | "sticky" | "grouping";

const SECTIONS = [
  { key: "columns", label: "Columns", title: "Columns", icon: <Icon icon={Columns3} size="sm" /> },
  { key: "density", label: "Density", title: "Density", icon: <Icon icon={TableIcon} size="sm" /> },
  { key: "sticky", label: "Sticky", title: "Sticky columns", icon: <Icon icon={Pin} size="sm" /> },
  { key: "grouping", label: "Grouping", title: "Grouping", icon: <Icon icon={GroupRows} size="sm" /> },
] as const;

const FROZEN_OFF = "Freezing is off on a narrow screen: a pinned column would leave too little width to scroll the rest.";

export function ViewOptions({ view, onChange, columns, locked, defaults, groupable, isCompact }: {
  view: ViewState;
  onChange: (view: ViewState) => void;
  columns: { key: string; header: string }[];
  locked: string[];
  defaults: string[];
  groupable: { key: string; header: string }[];
  isCompact: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [section, setSection] = useState<SectionKey>("columns");
  const panelId = useId();
  const set = (patch: Partial<ViewState>) => onChange({ ...view, ...patch });

  const sticky = (label: string, key: "stickyStart" | "stickyEnd", one: string, two: string) => (
    <RadioList label={label} value={isCompact ? "none" : view[key]} isDisabled={isCompact} disabledMessage={FROZEN_OFF} onChange={(v) => set({ [key]: v as StickyEdge })}>
      <RadioListItem value="none" label="None" />
      <RadioListItem value="one" label={one} />
      <RadioListItem value="two" label={two} />
    </RadioList>
  );

  const body = {
    columns: <ColumnsPanel all={columns} locked={locked} value={view.columnKeys} defaults={defaults} onChange={(columnKeys) => set({ columnKeys })} />,
    density: (
      <VStack gap={0} paddingInline={4} paddingBlockEnd={4}>
        <RadioList label="Density" isLabelHidden value={view.density} onChange={(v) => set({ density: v as Density })}>
          <RadioListItem value="compact" label="Compact" />
          <RadioListItem value="balanced" label="Balanced" />
          <RadioListItem value="spacious" label="Spacious" />
        </RadioList>
      </VStack>
    ),
    sticky: (
      <VStack gap={4} paddingInline={4} paddingBlockEnd={4}>
        {sticky("First columns", "stickyStart", "First column", "First two columns")}
        {sticky("Last columns", "stickyEnd", "Last column", "Last two columns")}
      </VStack>
    ),
    grouping: (
      <VStack gap={0} paddingInline={4} paddingBlockEnd={4}>
        <RadioList label="Grouping" isLabelHidden value={view.grouping} onChange={(grouping) => set({ grouping })}>
          <RadioListItem value="none" label="None" />
          {groupable.map((c) => (
            <RadioListItem key={c.key} value={c.key} label={c.header} />
          ))}
        </RadioList>
      </VStack>
    ),
  }[section];

  const trigger = <Button label="View options" variant="ghost" size="sm" endContent={<Icon icon={ChevronDown} size="sm" />} onClick={isCompact ? () => setIsOpen(true) : undefined} />;

  if (isCompact) {
    return (
      <>
        {trigger}
        <BottomSheet isOpen={isOpen} onOpenChange={setIsOpen} label="View options" height="tall" padding={0}>
          <VStack gap={0}>
            <TabList value={section} onChange={(v) => setSection(v as SectionKey)} role="tablist" hasDivider xstyle={styles.viewSheetTabs}>
              {SECTIONS.map((s) => (
                <Tab key={s.key} id={`${panelId}-${s.key}`} value={s.key} label={s.label} icon={s.icon} panelId={panelId} />
              ))}
            </TabList>
            <VStack gap={0} id={panelId} role="tabpanel" aria-labelledby={`${panelId}-${section}`} paddingBlockStart={3}>
              {body}
            </VStack>
          </VStack>
        </BottomSheet>
      </>
    );
  }

  return (
    <Popover
      placement="below"
      alignment="end"
      width={660}
      label="View options"
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      xstyle={styles.viewPopoverSurface}
      content={
        <HStack gap={0} xstyle={styles.viewPopover}>
          <Section variant="transparent" padding={1} dividers={["end"]} xstyle={styles.viewRail}>
            <VStack gap={1}>
              {SECTIONS.map((s) => (
                <Button key={s.key} label={s.label} variant={section === s.key ? "secondary" : "ghost"} icon={s.icon} xstyle={styles.railItem} onClick={() => setSection(s.key)} />
              ))}
            </VStack>
          </Section>
          <StackItem size="fill">
            <VStack gap={0} minHeight={0} xstyle={styles.viewPanel}>
              <VStack gap={0} padding={4} paddingBlockEnd={3}>
                <Heading level={3}>{SECTIONS.find((s) => s.key === section)?.title}</Heading>
              </VStack>
              {body}
            </VStack>
          </StackItem>
        </HStack>
      }
    >
      {trigger}
    </Popover>
  );
}
