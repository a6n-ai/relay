const FRAME_HEAD =
  '<base target="_blank"><meta name="referrer" content="no-referrer"><style>html,body{margin:0}html{background:#fff;color:#111}body{padding:16px;font:14px/1.5 ui-sans-serif,system-ui,sans-serif}</style>';

// First in the document, so the letter cannot loosen it. Backstop for the sanitizer's remote-load checks.
const CSP_BLOCK =
  "default-src 'none'; img-src data: cid:; style-src 'unsafe-inline'; font-src data:; media-src 'none'; frame-src 'none'; form-action 'none'";
const CSP_SHOW =
  "default-src 'none'; img-src data: https:; style-src 'unsafe-inline' https:; font-src data: https:; media-src 'none'; frame-src 'none'; form-action 'none'";

// A target of _self would beat the base default and load the page inside the frame.
export const inertLinks = (html: string) => html.replace(/[\s/]+target\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");

// Mail with no layout of its own reads better as text in the console's own colours than on a white page.
export const isPlainLetter = (html: string) => !/<(table|img|style|video|svg|picture)\b|\s(style|bgcolor|background)\s*=/i.test(html);

export function letterSrcDoc(htmlSafe: string, blockRemote: boolean): string {
  const csp = blockRemote ? CSP_BLOCK : CSP_SHOW;
  return `<meta http-equiv="Content-Security-Policy" content="${csp}">${FRAME_HEAD}${htmlSafe}`;
}
