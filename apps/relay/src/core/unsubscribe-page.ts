import { PREFERENCES_SLOT } from "@foundry/editor/page";
import type { Theme } from "@foundry/editor/theme";
import type { PreferenceView } from "../shared/topics";

/** What the last press did, for the success page. */
export type PageResult = "stopped" | "returned" | "saved" | "undone" | "undo_expired";

const PAGE_CSS = `
body{margin:0;background:#fafafa;color:#171717;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
main{max-width:480px;box-sizing:border-box;margin:0 auto;padding:64px 24px}
main>h1{font-size:24px;line-height:1.25;letter-spacing:-.02em;margin:0 0 8px}
main>p{margin:0 0 24px;color:#4d4d4d}`;

// Everything is held to .prefs, because this also goes into pages that people design themselves.
const PREFS_CSS = `
.prefs,.prefs *{box-sizing:border-box}
.prefs{font-size:16px;line-height:1.5;margin:0 0 16px}
.prefs h2{font-size:20px;line-height:1.3;margin:0 0 8px}
.prefs p{margin:0 0 16px}
.prefs form{margin:0}
.prefs form+form{margin-top:12px}
.prefs fieldset{border:1px solid #e5e5e5;border-radius:6px;background:#fff;color:#171717;margin:0 0 16px;padding:0}
.prefs legend{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.prefs label{display:flex;gap:12px;padding:14px 16px;cursor:pointer}
.prefs label+label{border-top:1px solid #e5e5e5}
.prefs label input{width:18px;height:18px;margin:3px 0 0;flex:none;accent-color:#171717}
.prefs label b{display:block;font-weight:500;overflow-wrap:anywhere}
.prefs label small{display:block;font-size:14px;color:#4d4d4d;overflow-wrap:anywhere}
.prefs button{font:inherit;font-weight:500;width:100%;min-height:44px;padding:8px 16px;border-radius:var(--radius,6px);border:1px solid var(--bg,#171717);background:var(--bg,#171717);color:var(--fg,#fff);cursor:pointer}
.prefs button.quiet{background:#fff;color:#171717;border-color:#d4d4d4}
.prefs :focus-visible{outline:2px solid #0b57d0;outline-offset:2px}`;

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const head = (title: string, css: string) => `<meta name="robots" content="noindex"><title>${title}</title><style>${css}</style>`;

const page = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head(title, PAGE_CSS + PREFS_CSS)}</head><body><main>${body}</main></body></html>`;

const press = (action: string, label: string, quiet = false) =>
  `<form method="post"><input type="hidden" name="action" value="${action}"><button${quiet ? ' class="quiet"' : ""}>${label}</button></form>`;

/** Call when publishing: gives the form the page's own button colours. The theme's values are checked when it is parsed. */
export const wrapPublished = (html: string, { button }: Theme) =>
  html.replace(PREFERENCES_SLOT, `<div class="prefs" style="--bg:${button.background};--fg:${button.color};--radius:${button.radius}px">${PREFERENCES_SLOT}</div>`);

/** Null when the published page has no place for the form: the caller then shows Relay's own page. */
function fill(published: string | null, title: string, form: string): string | null {
  if (!published?.includes(PREFERENCES_SLOT)) return null;
  // Functions, because "$&" in a topic's name means something in a replacement string.
  return published
    .replace("</head>", () => `${head(title, PREFS_CSS)}</head>`)
    .replace(PREFERENCES_SLOT, () => form)
    .replaceAll(PREFERENCES_SLOT, "");
}

export const messagePage = (text: string) => page("Unsubscribe", `<h1>${escape(text)}</h1>`);

type Parts = { title: string; heading: string; intro: string; form: string };
const prefs = (form: string) => (form ? `<div class="prefs">${form}</div>` : "");

function partsOf(view: PreferenceView | null): Parts {
  const title = "Email preferences";
  if (view?.stopped === "blocked") return { title, heading: "You are unsubscribed.", intro: "These emails are not sent to you.", form: "" };
  if (view?.stopped === "person")
    return { title, heading: "You are unsubscribed.", intro: "You can start getting these emails again.", form: press("return", "Subscribe again") };
  const intro = "You will still get receipts and account emails.";
  // Without choices to show, a way out must still be there.
  if (!view || view.topics.length === 0) return { title: "Unsubscribe", heading: "Unsubscribe from these emails?", intro, form: press("stop", "Unsubscribe") };
  const topics = view.topics
    .map(
      (t) =>
        `<label><input type="checkbox" name="topic" value="${escape(t.id)}"${t.subscribed ? " checked" : ""}><span><b>${escape(t.name)}</b>${t.description ? `<small>${escape(t.description)}</small>` : ""}</span></label>`,
    )
    .join("");
  return {
    title,
    heading: "Choose the emails you get",
    intro,
    form: `<form method="post"><input type="hidden" name="action" value="save"><fieldset><legend>Emails</legend>${topics}</fieldset><button>Save choices</button></form>
${press("stop", "Unsubscribe from everything", true)}`,
  };
}

/** `published` is the app's own page. It has its own words, so only someone who already stopped is told so above the form. */
export function preferencePage(view: PreferenceView | null, published: string | null = null): string {
  const { title, heading, intro, form } = partsOf(view);
  const status = view?.stopped ? `<h2>${heading}</h2><p>${intro}</p>` : "";
  return fill(published, title, status + form) ?? page(title, `<h1>${heading}</h1><p>${intro}</p>${prefs(form)}`);
}

const RESULTS: Record<PageResult, string> = {
  stopped: "You are unsubscribed.",
  returned: "You are subscribed again.",
  saved: "Your choices are saved.",
  undone: "Your last change is undone.",
  undo_expired: "This change can no longer be undone.",
};

export function resultPage(result: PageResult, canUndo: boolean, published: string | null = null): string {
  const undo = canUndo ? press("undo", "Undo", true) : "";
  return (
    fill(published, "Email preferences", `<h2>${RESULTS[result]}</h2>${undo}`) ??
    page("Email preferences", `<h1>${RESULTS[result]}</h1><p>To change this later, open the unsubscribe link in the email again.</p>${prefs(undo)}`)
  );
}
