import { Button } from "../kit/button";
import { CommandPalette, CommandPaletteInput } from "@astryxdesign/core/CommandPalette";
import { type SearchableItem } from "@astryxdesign/core/Typeahead";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../kit/dialog";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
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
          <PersonPicker onPick={setPerson} onClose={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function PersonPicker({ onPick, onClose }: { onPick: (person: Person) => void; onClose: () => void }) {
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

  // The search runs above; the palette only lists what came back and handles the arrow keys.
  const source = useMemo(() => {
    const items: SearchableItem[] = [
      ...(newPhone ? [{ id: newPhone, label: `Message ${newPhone}` }] : []),
      ...(Array.isArray(found) ? found : []).map((x) => ({ id: x.id, label: x.name ?? x.phone })),
    ];
    return { bootstrap: () => items, search: () => items };
  }, [found, newPhone]);

  return (
    <div className="grid gap-3">
      {/* The inline palette swallows Escape; it has to keep closing the dialog. */}
      <div
        onKeyDownCapture={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
      >
        <CommandPalette
          isInline
          isOpen
          onOpenChange={() => {}}
          label="Choose a person"
          width="100%"
          maxHeight="40dvh"
          searchSource={source}
          value=""
          emptySearchText={null}
          emptyBootstrapText={null}
          onValueChange={(id) => {
            if (id === newPhone) return onPick({ name: null, phone: newPhone });
            const x = people.find((person) => person.id === id);
            if (x && !x.stopped) onPick(x);
          }}
          input={<CommandPaletteInput hasAutoFocus label="Search people" placeholder={seesContacts ? "Search or type a phone number" : "Type a phone number"} value={query} onValueChange={setQuery} />}
          renderItem={(item) => {
            const x = people.find((person) => person.id === item.id);
            if (!x) return item.label;
            return (
              <span className={x.stopped ? "grid min-w-0 opacity-50" : "grid min-w-0"} aria-disabled={x.stopped || undefined}>
                <span className="truncate">{item.label}</span>
                {x.name || x.stopped ? (
                  <Hint as="span" size="xs" className="truncate tabular-nums">
                    {[x.name ? x.phone : null, x.stopped ? "Asked for no more messages" : null].filter(Boolean).join(" · ")}
                  </Hint>
                ) : null}
              </span>
            );
          }}
        />
      </div>
      <div role="status">{note ? <Hint>{note}</Hint> : null}</div>
      <Hint>Message only people who agreed to hear from you on WhatsApp.</Hint>
    </div>
  );
}
