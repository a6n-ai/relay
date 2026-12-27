import alloFont from "./allo-latin.woff2?url";
import { ART_VERSION, SITE_ORIGIN } from "../../shared/site";

/** A page's link preview image, from public/landing. */
export function shareImage(file: string, alt: string) {
  const url = `${SITE_ORIGIN}/landing/${file}?v=${ART_VERSION}`;
  return [
    { property: "og:image", content: url },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    { property: "og:image:alt", content: alt },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:image", content: url },
  ];
}

/** What a shared link shows when its page sets nothing of its own. A page's own tags win over these. */
export const DEFAULT_PREVIEW = [
  { property: "og:type", content: "website" },
  { property: "og:site_name", content: "Relay" },
  { property: "og:description", content: "Relay sends your product’s email, gives your team mailboxes on your domain, and keeps a record of every message." },
  ...shareImage("og.png", "Relay: every email, on record."),
];

export const ICONS = [
  { rel: "icon", href: `/favicon.ico?v=${ART_VERSION}`, sizes: "32x32" },
  { rel: "icon", href: `/favicon.svg?v=${ART_VERSION}`, type: "image/svg+xml" },
  { rel: "apple-touch-icon", href: `/apple-touch-icon.png?v=${ART_VERSION}` },
];

/** Where a page sits on the site, for search results. */
export function breadcrumb(name: string, path: string) {
  return {
    type: "application/ld+json",
    children: JSON.stringify({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Relay", item: SITE_ORIGIN },
        { "@type": "ListItem", position: 2, name, item: `${SITE_ORIGIN}${path}` },
      ],
    }),
  };
}

/** The large heading is the first thing to paint, so its font loads with the page. */
export const FONT_PRELOAD = { rel: "preload", as: "font", type: "font/woff2", href: alloFont, crossOrigin: "anonymous" as const };
