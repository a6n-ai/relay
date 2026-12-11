import { describe, expect, it } from "vitest";
import { appName, defaultApp, liveApps } from "../src/shared/scope";

const apps = [
  { id: "a1", name: "Old", archivedAt: new Date() },
  { id: "a2", name: "Shop", archivedAt: null },
  { id: "a3", name: "Blog" },
];

describe("liveApps", () => {
  it("leaves out archived apps", () => {
    expect(liveApps(apps).map((a) => a.id)).toEqual(["a2", "a3"]);
  });
  it("keeps one archived app on request, for a filter that is already set", () => {
    expect(liveApps(apps, "a1").map((a) => a.id)).toEqual(["a1", "a2", "a3"]);
    expect(liveApps(apps, "a9").map((a) => a.id)).toEqual(["a2", "a3"]);
  });
  it("does not touch name labels", () => {
    expect(appName(apps, "a1", "—")).toBe("Old");
  });
  it("never picks an archived app as the default", () => {
    expect(defaultApp(apps, false)).toBe("a2");
    expect(defaultApp(apps, true)).toBeUndefined();
  });
});
