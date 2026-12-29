import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Item } from "@astryxdesign/core/Item";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { List } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import GripVertical from "lucide-react/icons/grip-vertical";
import Plus from "lucide-react/icons/plus";
import X from "lucide-react/icons/x";
import { type ReactNode, useId } from "react";
import { reorderStyles, styles } from "./styles";
import { useColumnReorder } from "./use-column-reorder";

function Panel({ title, action, empty, isEnd, children }: { title: string; action: ReactNode; empty: string | null; isEnd?: boolean; children: ReactNode }) {
  const id = useId();
  const pad = isEnd ? styles.transferPadEnd : styles.transferPadStart;
  return (
    <VStack gap={0} role="group" aria-labelledby={id} xstyle={[styles.transferPanel, isEnd && styles.transferPanelDivider]}>
      <HStack gap={2} vAlign="center" hAlign="between" paddingBlock={2} xstyle={[styles.transferPanelHeader, pad]}>
        <Text id={id} type="label" color="secondary">
          {title}
        </Text>
        {action}
      </HStack>
      <VStack gap={0} xstyle={styles.transferPanelBody}>
        {empty ? (
          <VStack gap={0} vAlign="center" hAlign="center" minHeight="100%" paddingBlock={4} xstyle={[styles.transferEmpty, pad]}>
            <Text type="supporting" color="secondary">
              {empty}
            </Text>
          </VStack>
        ) : (
          <List density="compact" header={<VisuallyHidden>{title}</VisuallyHidden>}>
            {children}
          </List>
        )}
      </VStack>
    </VStack>
  );
}

/** Displayed columns (reorder, remove) beside the available ones (add). */
export function ColumnsPanel({ all, locked, value, defaults, onChange }: { all: { key: string; header: string }[]; locked: string[]; value: string[]; defaults: string[]; onChange: (keys: string[]) => void }) {
  const hintId = useId();
  const label = (key: string) => all.find((c) => c.key === key)?.header ?? key;
  const { session, drop, rowRefs, gripProps } = useColumnReorder(value, label, onChange);
  const available = all.filter((c) => !value.includes(c.key));

  return (
    <VStack gap={0} minHeight={0} xstyle={styles.transferRoot}>
      <VisuallyHidden id={hintId}>Press Space or Enter to pick up a column. Use the arrow keys to move it, Space or Enter to drop, or Escape to cancel.</VisuallyHidden>
      <HStack gap={0} minHeight={0} xstyle={styles.transferPanels}>
        <Panel title="Displayed columns" empty={null} action={<Button label="Restore" variant="ghost" size="sm" xstyle={styles.transferHeaderAction} onClick={() => onChange(defaults)} />}>
          {value.map((key) => {
            const isPicked = session?.key === key && session.mode === "keyboard";
            const isDragging = session?.key === key && session.mode === "pointer" && session.hasPointerMoved === true;
            const isLocked = locked.includes(key);
            return (
              <Item
                key={key}
                as="li"
                density="compact"
                ref={(node: HTMLElement | null) => {
                  if (node) rowRefs.current.set(key, node);
                  else rowRefs.current.delete(key);
                }}
                label={label(key)}
                startContent={
                  <IconButton
                    label={`Reorder ${label(key)}`}
                    aria-describedby={hintId}
                    aria-pressed={isPicked}
                    variant="ghost"
                    size="sm"
                    icon={<Icon icon={GripVertical} size="sm" />}
                    xstyle={[styles.transferGrip, reorderStyles.handle, (isPicked || isDragging) && reorderStyles.handleActive]}
                    {...gripProps(key)}
                  />
                }
                endContent={
                  <IconButton
                    label={`Remove ${label(key)}`}
                    variant="ghost"
                    size="sm"
                    isDisabled={isLocked}
                    tooltip={isLocked ? `${label(key)} names every row, so it cannot be removed.` : undefined}
                    icon={<Icon icon={X} size="sm" />}
                    xstyle={styles.transferEndAction}
                    onClick={() => onChange(value.filter((k) => k !== key))}
                  />
                }
                xstyle={[styles.transferItem, styles.transferPadStart, isPicked && styles.transferItemPicked, isDragging && reorderStyles.source, drop?.key === key && (drop.position === "before" ? reorderStyles.dropBefore : reorderStyles.dropAfter)]}
              />
            );
          })}
        </Panel>
        <Panel
          title="Available columns"
          isEnd
          empty={available.length ? null : "All columns are displayed."}
          action={<Button label="Select all" variant="ghost" size="sm" xstyle={styles.transferHeaderAction} isDisabled={!available.length} onClick={() => onChange([...value, ...available.map((c) => c.key)])} />}
        >
          {available.map((c) => (
            <Item
              key={c.key}
              as="li"
              density="compact"
              label={c.header}
              endContent={<IconButton label={`Add ${c.header}`} variant="ghost" size="sm" icon={<Icon icon={Plus} size="sm" />} xstyle={styles.transferEndAction} onClick={() => onChange([...value, c.key])} />}
              xstyle={[styles.transferItem, styles.transferPadEnd]}
            />
          ))}
        </Panel>
      </HStack>
    </VStack>
  );
}
