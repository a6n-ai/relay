import { Card } from "@astryxdesign/core/Card";
import { Item } from "@astryxdesign/core/Item";
import { cloneElement, createContext, type HTMLAttributes, type ReactElement, type ReactNode, useContext } from "react";

const InList = createContext(false);
const join = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

export function EntityList({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Card data-slot="entity-list" padding={0} className={className}>
      <ul className="divide-y divide-border">
        <InList.Provider value={true}>{children}</InList.Provider>
      </ul>
    </Card>
  );
}

export function Entity({ left, right, link, children, className }: HTMLAttributes<HTMLElement> & { left?: ReactNode; right?: ReactNode; link?: ReactElement<{ className?: string }> }) {
  const inList = useContext(InList);
  const row = (
    <Item
      as={inList ? "li" : "div"}
      startContent={left}
      // Links and buttons sit above the row link.
      endContent={right ? <div className="relative flex items-center gap-2">{right}</div> : undefined}
      label={
        <>
          {link ? cloneElement(link, { className: join(link.props.className, "absolute inset-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset") }) : null}
          {children}
        </>
      }
      className={join("relative min-w-0 px-4 py-3", link && "hover:bg-muted/50", className)}
    />
  );
  return inList ? row : <Card padding={0}>{row}</Card>;
}

export function EntityContent({ title, description, fill, className }: { title?: ReactNode; description?: ReactNode; fill?: boolean; className?: string }) {
  return (
    <div className={join("min-w-0", fill && "flex-1", className)}>
      {title ? <div className="truncate font-medium">{title}</div> : null}
      {description ? <div className="text-sm text-muted-foreground">{description}</div> : null}
    </div>
  );
}
