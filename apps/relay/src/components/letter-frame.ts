const FRAME_HEAD =
  '<base target="_blank"><meta name="referrer" content="no-referrer"><style>*,*::before,*::after{box-sizing:border-box}html,body{margin:0;background:#fff;color:#111;color-scheme:light;font:14px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;overflow-wrap:anywhere}body{padding:16px;overflow-x:auto;overflow-y:hidden}img,svg,video,canvas{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap;max-width:100%}</style>';

// First in the document, so the letter cannot loosen it. Backstop for the sanitizer's remote-load checks.
const CSP_BLOCK =
  "default-src 'none'; img-src data: cid:; style-src 'unsafe-inline'; font-src data:; media-src 'none'; frame-src 'none'; form-action 'none'";
const CSP_SHOW =
  "default-src 'none'; img-src data: https:; style-src 'unsafe-inline' https:; font-src data: https:; media-src 'none'; frame-src 'none'; form-action 'none'";

// A target of _self would beat the base default and load the page inside the frame.
export const inertLinks = (html: string) => html.replace(/[\s/]+target\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");

// Mail with no layout of its own reads better as text in the console's own colours than on a white page.
export const isPlainLetter = (html: string) => !/<(table|img|style|video|svg|picture)\b|\s(style|bgcolor|background)\s*=/i.test(html);

// The only script a letter frame may run: it reports the height. The origin stays opaque, so the frame holds no cookies.
export const HEIGHT_SCRIPT =
  'addEventListener("load",()=>{const d=document.documentElement,s=()=>parent.postMessage({relayHeight:Math.ceil(Math.max(d.offsetHeight,document.body.scrollHeight))},"*");new ResizeObserver(s).observe(document.body);addEventListener("message",s);s()})';
export const HEIGHT_SCRIPT_HASH = "sha256-mScRI+vrfeRwMiHp+z34xP/iC6WK5CQvmG5uNXj2Xfk=";

export function letterSrcDoc(htmlSafe: string, blockRemote: boolean, measure = false): string {
  const csp = blockRemote ? CSP_BLOCK : CSP_SHOW;
  if (!measure) return `<meta http-equiv="Content-Security-Policy" content="${csp}">${FRAME_HEAD}${htmlSafe}`;
  return `<meta http-equiv="Content-Security-Policy" content="${csp}; script-src '${HEIGHT_SCRIPT_HASH}'">${FRAME_HEAD}<script>${HEIGHT_SCRIPT}</script>${htmlSafe}`;
}
