// The service bindings a workspace app can read its audience from.
export const AUDIENCE_BINDINGS = ["TIFFIN_AUDIENCE", "GHARKA_AUDIENCE"] as const;

// What the platform admin sees on the connect button; the loader returns no name for a binding.
export const AUDIENCE_BINDING_NAMES: Record<(typeof AUDIENCE_BINDINGS)[number], string> = { TIFFIN_AUDIENCE: "TiffinGrab", GHARKA_AUDIENCE: "Gharka" };
