import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useRef, useState } from "react";
import { composeFn, fetchComposeBoxes } from "../../console/mail.fns";
import { Field } from "../../components/form/field";
import { FormActions, FormError } from "../../components/form/form-parts";
import { SenderField } from "../../components/form/sender-field";
import { TextField } from "../../components/form/text-field";
import { type EditorValue, RichEditor } from "../../components/editor/rich-editor";
import { useSubmit } from "../../components/lib/use-submit";
import { CreatePage, FormSection } from "../../components/page/create-page";
import { PageDenied } from "../../components/page/page-denied";
import { ListSkeleton } from "../../components/page/page-skeleton";
import type { Crumb } from "../../components/shell/page-header";

export const Route = createFileRoute("/_app/mail_/new")({
  loader: () => fetchComposeBoxes(),
  pendingComponent: () => <ListSkeleton columns={2} />,
  component: NewMessagePage,
});

const crumbs: Crumb[] = [{ label: "Mail", to: "/mail" }, { label: "New message" }];

function NewMessagePage() {
  const boxes = Route.useLoaderData();
  const navigate = useNavigate();
  const [from, setFrom] = useState(boxes?.[0]?.id ?? "");
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState<EditorValue>({ html: "", text: "", empty: true });
  const { pending, error, run } = useSubmit();
  // One key per page visit: a second tap on Send, or a retry after a dropped connection, goes out once.
  const key = useRef(crypto.randomUUID());
  if (!boxes) return <PageDenied crumbs={crumbs} />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(
      () => composeFn({ data: { addressId: from, to: to.trim(), subject, text: body.text, html: body.html, idempotencyKey: key.current } }),
      "Could not send this message. Try again.",
      {
        success: "Message sent",
        description: to.trim(),
        invalidate: false,
        after: (sent) => navigate({ to: "/mail", search: { tab: "sent", thread: sent.threadId } }),
      },
    );
  }

  return (
    <CreatePage
      crumbs={crumbs}
      description="Start a conversation. Replies come back to this mailbox."
      onSubmit={submit}
      actions={
        <>
          <FormError message={error} />
          <FormActions
            onCancel={() => void navigate({ to: "/mail", search: { tab: "all" } })}
            submitLabel="Send"
            pending={pending}
            pendingLabel="Sending…"
            disabled={!from || !to.trim() || !subject.trim() || body.empty}
            disabledReason="Choose a mailbox, then add who it goes to, a subject and a message."
          />
        </>
      }
    >
      <FormSection title="Message">
        <SenderField id="compose-from" senders={boxes.map((b) => ({ value: b.id, label: b.email }))} value={from} onChange={setFrom} />
        <TextField id="compose-to" label="To" type="email" inputMode="email" autoComplete="off" required wide value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com" />
        <TextField id="compose-subject" label="Subject" required wide maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} />
        <Field id="compose-body" label="Message" htmlFor={null}>
          <RichEditor label="Message" placeholder="Write your message" disabled={pending} onChange={setBody} />
        </Field>
      </FormSection>
    </CreatePage>
  );
}
