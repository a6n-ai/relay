import alloFont from "allo-font/fonts/webfonts/AlloVariableFriendly.woff2?url";
import { SITE_ORIGIN } from "../../shared/site";

/** A page's link preview image, from public/landing. */
export function shareImage(file: string, alt: string) {
  const url = `${SITE_ORIGIN}/landing/${file}`;
  return [
    { property: "og:image", content: url },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    { property: "og:image:alt", content: alt },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:image", content: url },
  ];
}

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
