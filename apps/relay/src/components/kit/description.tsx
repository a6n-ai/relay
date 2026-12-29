import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { createContext, type ReactNode, useContext } from "react";

const InList = createContext(false);

export function DescriptionList({ children, columns = 1, className }: { children: ReactNode; columns?: 1 | 2 | 3; className?: string }) {
  return (
    <MetadataList columns={columns === 1 ? "single" : columns} label={{ position: "top" }} className={className} data-slot="description-list">
      <InList.Provider value={true}>{children}</InList.Provider>
    </MetadataList>
  );
}

export function Description({ title, content }: { title: string; content: ReactNode }) {
  const item = <MetadataListItem label={title}>{content === null || content === undefined || content === "" ? "—" : content}</MetadataListItem>;
  return useContext(InList) ? item : <DescriptionList>{item}</DescriptionList>;
}
