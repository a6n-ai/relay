type Archivable = { id: string; archivedAt?: Date | null };

// Choices (a picker, a filter, a default) take live apps only. Labels for history keep reading the full list, so an archived app's name still shows on its old messages.
// `keep` is an archived app a filter is already set to, so the filter can still show and clear it.
export const liveApps = <T extends Archivable>(apps: T[], keep?: string): T[] => apps.filter((a) => !a.archivedAt || a.id === keep);

export const defaultApp = (apps: Archivable[], all: boolean): string | undefined => (all ? undefined : liveApps(apps)[0]?.id);

export const startApp = (apps: Archivable[], scopedAppId: string | undefined): string | undefined => scopedAppId ?? defaultApp(apps, false);

export const appName = (apps: { id: string; name: string }[], id: string | undefined, fallback: string): string => apps.find((a) => a.id === id)?.name ?? fallback;
