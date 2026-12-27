export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 40)
    .replace(/-+$/, "");
}

// A server error that names the slug also marks the slug field.
export function slugError(error: string | null): string | null {
  return error && /slug/i.test(error) ? error : null;
}
