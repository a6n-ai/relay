// Matches the server's limits (shared/schemas.ts), so a file the server would refuse is refused before it is read.
export const MAX_FILES = 3;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

type Named = { name: string; size: number };

export function attachProblem(current: Named[], added: Named[]): string | null {
  for (const file of added) {
    if (file.size > MAX_FILE_BYTES) return `${file.name} is over 5 MB.`;
    if (current.some((c) => c.name === file.name) || added.filter((a) => a.name === file.name).length > 1) return `${file.name} is already attached.`;
  }
  if (current.length + added.length > MAX_FILES) return `Attach up to ${MAX_FILES} files.`;
  return null;
}

export async function readAttachment(file: File): Promise<{ filename: string; contentType: string; content: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { filename: file.name, contentType: file.type || "application/octet-stream", content: btoa(binary) };
}
