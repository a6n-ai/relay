import { Button } from "@foundry/ui/admin/button";
import { Command, CommandInput, CommandItem, CommandList } from "@foundry/ui/command";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@foundry/ui/dialog";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { findWhatsAppPeopleFn, startWhatsAppChatFn } from "../../console/whatsapp.fns";
import { phoneSchema } from "../../shared/schemas";
import { ChoiceField } from "../form/choice-field";
import { Hint } from "../form/text";
import { useCan } from "../lib/use-can";
import { TemplateForm } from "./template-dialog";
import { uploadNewChatFile } from "./upload-file";

type SendingNumber = { id: string; phone: string; accountId: string };
type Person = { name: string | null; phone: string };
type Found = Awaited<ReturnType<typeof findWhatsAppPeopleFn>>;
type Props = { numbers: SendingNumber[]; numberId?: string; onOpenChange: (open: boolean) => void };

const SEARCH_PAUSE_MS = 200;

const typedPhone = (q: string): string | null => {
  const phone = q.replace(/[\s().-]/g, "");
  return phoneSchema.safeParse(phone).success ? phone : null;
};

/** WhatsApp lets a business open a chat only with an approved template: choose a person, then the template. */
export function NewChatDialog({ numbers, numberId, onOpenChange }: Props) {
  const navigate = useNavigate();
  const [from, setFrom] = useState(numberId ?? "");
  const [person, setPerson] = useState<Person | null>(null);
  const number = numbers.find((n) => n.id === from) ?? numbers[0];

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New chat</DialogTitle>
        </DialogHeader>
        {numbers.length > 1 ? (
          <ChoiceField id="new-chat-from" label="From" wide value={number.id} onChange={setFrom} options={numbers.map((n) => ({ value: n.id, label: n.phone }))} />
        ) : null}
        {person ? (
          <>
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{person.name ?? person.phone}</p>
                {person.name ? <Hint className="tabular-nums">{person.phone}</Hint> : null}
              </div>
              <Button variant="outline" onClick={() => setPerson(null)}>
                Change person
              </Button>
            </div>
            <TemplateForm
              key={number.id}
              accountId={number.accountId}
              upload={(file) => uploadNewChatFile(number.id, file)}
              send={(content, idempotencyKey) => startWhatsAppChatFn({ data: { numberId: number.id, to: person.phone, content, idempotencyKey } })}
              onSent={async ({ conversationId }) => {
                onOpenChange(false);
                await navigate({ to: "/whatsapp", search: { tab: "open", numberId, conversation: conversationId } });
              }}
            />
          </>
        ) : (
          <PersonPicker onPick={setPerson} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function PersonPicker({ onPick }: { onPick: (person: Person) => void }) {
  const seesContacts = useCan({ segment: ["read"] });
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found | "failed" | null>(null);
  const q = query.trim();

  useEffect(() => {
    if (!seesContacts) return;
    let current = true;
    const timer = setTimeout(
      () =>
        findWhatsAppPeopleFn({ data: { q } }).then(
          (people) => current && setFound(people),
          () => current && setFound("failed"),
        ),
      q ? SEARCH_PAUSE_MS : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q, seesContacts]);

  const people = Array.isArray(found) ? found : [];
  const phone = typedPhone(q);
  const newPhone = phone && !people.some((x) => x.phone === phone) ? phone : null;
  const note =
    people.length > 0 || newPhone
      ? null
      : found === "failed"
        ? "Could not load your contacts. You can still type a phone number."
        : seesContacts && found === null
          ? "Loading contacts…"
          : q
            ? "No contact matches. To message someone new, type their full number with the country code, such as +65 8123 4567."
            : "Type a phone number with its country code, such as +65 8123 4567.";

  return (
    <div className="grid gap-3">
      <Command shouldFilter={false}>
        <CommandInput autoFocus placeholder={seesContacts ? "Search or type a phone number" : "Type a phone number"} value={query} onValueChange={setQuery} />
        <CommandList>
          {newPhone ? (
            <CommandItem value={newPhone} onSelect={() => onPick({ name: null, phone: newPhone })}>
              Message {newPhone}
            </CommandItem>
          ) : null}
          {people.map((x) => (
            <CommandItem key={x.id} value={x.id} label={x.name ?? x.phone} disabled={x.stopped} onSelect={() => onPick(x)}>
              <span className="grid min-w-0">
                <span className="truncate">{x.name ?? x.phone}</span>
                {x.name || x.stopped ? (
                  <Hint as="span" size="xs" className="truncate tabular-nums">
                    {[x.name ? x.phone : null, x.stopped ? "Asked for no more messages" : null].filter(Boolean).join(" · ")}
                  </Hint>
                ) : null}
              </span>
            </CommandItem>
          ))}
        </CommandList>
      </Command>
      <div role="status">{note ? <Hint>{note}</Hint> : null}</div>
      <Hint>Message only people who agreed to hear from you on WhatsApp.</Hint>
    </div>
  );
}
