import { Card } from "@astryxdesign/core/Card";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { createContext, type ReactNode, useContext } from "react";

const InList = createContext(false);

// Boxed like the tables. `bare` is for a list that already sits in a card.
export function DescriptionList({ children, columns = 1, className, bare = false }: { children: ReactNode; columns?: 1 | 2 | 3; className?: string; bare?: boolean }) {
  const list = (
    <MetadataList columns={columns === 1 ? "single" : columns} label={{ position: "top" }} data-slot="description-list">
      <InList.Provider value={true}>{children}</InList.Provider>
    </MetadataList>
  );
  return <div className={className}>{bare ? list : <Card>{list}</Card>}</div>;
}

export function Description({ title, content }: { title: string; content: ReactNode }) {
  const item = <MetadataListItem label={title}>{content === null || content === undefined || content === "" ? "—" : content}</MetadataListItem>;
  return useContext(InList) ? item : <DescriptionList>{item}</DescriptionList>;
}
