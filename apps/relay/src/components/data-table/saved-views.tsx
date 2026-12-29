import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Section } from "@astryxdesign/core/Section";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import Pencil from "lucide-react/icons/pencil";
import X from "lucide-react/icons/x";
import { useState } from "react";
import { styles } from "./styles";
import type { SavedView } from "./types";

export function SavedViewsBar({ views, activeId, onApply, onEdit }: { views: SavedView[]; activeId: string | null; onApply: (view: SavedView | null) => void; onEdit: (view: SavedView) => void }) {
  const active = views.find((v) => v.id === activeId);
  return (
    <HStack gap={2} vAlign="center" wrap="wrap" minHeight={32} role="group" aria-label="Saved views">
      <ToggleButton label="All" size="sm" isPressed={!active} onPressedChange={() => onApply(null)} />
      {views.map((v) => (
        <ToggleButton key={v.id} label={v.name} size="sm" isPressed={v.id === activeId} onPressedChange={() => onApply(v)} />
      ))}
      {active ? <IconButton label={`Edit ${active.name}`} tooltip={`Edit ${active.name}`} variant="ghost" size="sm" icon={<Icon icon={Pencil} size="sm" />} onClick={() => onEdit(active)} /> : null}
      {views.length === 0 ? (
        <Text type="supporting" color="secondary">
          No saved views on this device yet.
        </Text>
      ) : null}
    </HStack>
  );
}

/** A dialog with a pointer and a sheet on a phone. Mount it only while open: the name field starts from `name`. */
export function SavedViewForm({ title, name: initial, isCompact, onClose, onSave, onDelete }: { title: string; name: string; isCompact: boolean; onClose: () => void; onSave: (name: string) => void; onDelete?: () => void }) {
  const [name, setName] = useState(initial);
  const subtitle = "Keeps the search, filters and table settings. Saved on this device.";
  const close = (open: boolean) => !open && onClose();
  const fields = (
    <>
      <TextInput label="Name" value={name} onChange={setName} hasAutoFocus />
      <HStack gap={2} vAlign="center">
        {onDelete ? <Button label="Delete view" variant="destructive" onClick={onDelete} /> : null}
        <StackItem size="fill">
          <HStack hAlign="end">
            <Button label="Save view" variant="primary" isDisabled={!name.trim()} onClick={() => onSave(name.trim())} />
          </HStack>
        </StackItem>
      </HStack>
    </>
  );

  if (isCompact) {
    return (
      <BottomSheet isOpen onOpenChange={close} label={title} purpose="form" height="tall">
        <Section variant="transparent" padding={4} paddingBlockStart={0}>
          <VStack gap={4}>
            <HStack gap={2}>
              <StackItem size="fill">
                <VStack gap={1}>
                  <Heading level={3}>{title}</Heading>
                  <Text type="supporting" color="secondary">
                    {subtitle}
                  </Text>
                </VStack>
              </StackItem>
              <IconButton label="Close" variant="ghost" size="sm" icon={<Icon icon={X} size="sm" />} onClick={onClose} />
            </HStack>
            {fields}
          </VStack>
        </Section>
      </BottomSheet>
    );
  }
  return (
    <Dialog isOpen onOpenChange={close} purpose="form" width={400}>
      <DialogHeader title={title} subtitle={subtitle} onOpenChange={close} xstyle={styles.dialogHeaderBleed} />
      <Section variant="transparent" padding={4}>
        <VStack gap={4}>{fields}</VStack>
      </Section>
    </Dialog>
  );
}
