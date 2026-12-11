import { useDeferredValue } from "react";
import { fillUnsubscribe, renderMerge, sampleValues } from "../../shared/merge";
import { Hint, SectionTitle } from "../form/text";
import { LetterView } from "../letter-view";

// Renders what is typed, with sample contact details, without saving first.
export function LetterPreview({ subject, html, text }: { subject: string; html: string; text: string }) {
  const body = useDeferredValue(html);
  const values = sampleValues(subject, body, text);
  const fill = (source: string, mode: "html" | "text") => fillUnsubscribe(renderMerge(source, values, mode), "#");
  return (
    <section aria-label="Preview" className="grid min-w-0 gap-2">
      <SectionTitle>Preview</SectionTitle>
      <p className="text-sm font-medium wrap-break-word">{renderMerge(subject, values, "subject") || "(no subject)"}</p>
      {body.trim() || text.trim() ? (
        <LetterView
          draft
          htmlSafe={body.trim() ? fill(body, "html") : null}
          text={fill(text, "text")}
          blockedRemote={0}
          images={false}
          onShowImages={() => undefined}
        />
      ) : (
        <Hint>Nothing to preview yet.</Hint>
      )}
    </section>
  );
}
