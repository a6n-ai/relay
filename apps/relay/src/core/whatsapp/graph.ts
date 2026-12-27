export const GRAPH_URL = "https://graph.facebook.com/v27.0";

// The error is stored and shown to operators; Meta's text can quote the request.
export const scrub = (text: string, token: string): string => text.replaceAll(token, "[token]").replace(/\d{7,}/g, "[number]");
