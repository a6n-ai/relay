import { fetchAppDetail, fetchAppStanding, fetchAudienceHook, fetchEmbedOrigins } from "../../console/apps.fns";

// One loader for the app's Overview and Settings tabs.
export async function loadApp(appId: string) {
  const data = await fetchAppDetail({ data: { appId } });
  if (!data) return null;
  const [hook, origins, standing] = await Promise.all([
    fetchAudienceHook({ data: { appId } }),
    fetchEmbedOrigins({ data: { appId } }),
    fetchAppStanding({ data: { appId } }),
  ]);
  return { ...data, hook, origins: origins ?? [], standing };
}
