export const trimSlash = (pathname: string) => (pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname);

// A record belongs to one workspace, so its page cannot follow a workspace switch: go to that section's list.
export const afterSwitch = (pathname: string, params: object) => (Object.keys(params).length ? `/${pathname.split("/")[1]}` : pathname);

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

// Kit row links take a finished path, not a route and its params.
export const fillPath = (to: string, params?: Record<string, string>) => to.replace(/\$(\w+)/g, (match, key: string) => params?.[key] ?? match);
