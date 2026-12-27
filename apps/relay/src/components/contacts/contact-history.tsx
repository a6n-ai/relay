import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { Entity, EntityContent } from "@foundry/ui/admin/entity";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import type { ContactChatView, ContactMailView } from "../../shared/views";
import { formatDate } from "../lib/format-date";
import { EntitySection } from "../page/entity-section";

const FIRST = 5;
const KIND: Record<ContactMailView["kind"], string> = { campaign: "Campaign", received: "Received", reply: "Our reply", app: "Sent by an app" };
const oneLine = (text: string | null) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, 140);

// A long history must not push the rest of the page away.
function History<T>({ title, description, items, row }: { title: string; description: string; items: T[]; row: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const more = items.length > FIRST && !all;
  return (
    <EntitySection
      title={title}
      description={description}
      empty=""
      action={
        more ? (
          <Button variant="outline" onClick={() => setAll(true)}>
            Show all {items.length}
          </Button>
        ) : undefined
      }
    >
      {(more ? items.slice(0, FIRST) : items).map(row)}
    </EntitySection>
  );
}

export function ContactHistory({ mail, chats }: { mail: ContactMailView[]; chats: ContactChatView[] }) {
  const navigate = useNavigate();
  const openMail = (m: ContactMailView) => {
    if (m.campaignId) return () => void navigate({ to: "/campaigns/$campaignId", params: { campaignId: m.campaignId as string }, search: { appId: m.appId } });
    if (m.threadId && m.kind !== "app") return () => void navigate({ to: "/mail", search: { tab: "all", thread: m.threadId as string } });
    return null;
  };
  return (
    <>
      <History
        title="WhatsApp"
        description="Chats on the numbers you can open."
        items={chats}
        row={(c) => (
          <Entity
            key={c.id}
            right={
              <>
                <Badge variant="outline">{c.status === "open" ? "Open" : "Solved"}</Badge>
                <Button
                  variant="outline"
                  aria-label={`Open chat on ${c.phone}`}
                  onClick={() => void navigate({ to: "/whatsapp", search: { tab: c.status, numberId: c.numberId, conversation: c.id } })}
                >
                  Open chat
                </Button>
              </>
            }
          >
            <EntityContent fill title={oneLine(c.preview) || "No text"} description={`${c.phone} · ${formatDate(c.lastMessageAt)}`} />
          </Entity>
        )}
      />
      <History
        title="Emails"
        description="The newest mail to and from this person, in the mailboxes you can open."
        items={mail}
        row={(m) => {
          const open = openMail(m);
          const facts = [KIND[m.kind], m.campaignName, formatDate(m.at), m.campaignId && `Opened ${m.opens}, clicked ${m.clicks}`, m.kind !== "app" && oneLine(m.text)];
          return (
            <Entity
              key={m.id}
              right={
                open ? (
                  <Button variant="outline" aria-label={`Open ${m.subject || "email"}`} onClick={open}>
                    {m.campaignId ? "Open campaign" : "Open email"}
                  </Button>
                ) : undefined
              }
            >
              <EntityContent fill title={m.subject || "(no subject)"} description={facts.filter(Boolean).join(" · ")} />
            </Entity>
          );
        }}
      />
    </>
  );
}
