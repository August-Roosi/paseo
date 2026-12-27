import { describe, expect, it } from "vitest";
import { parseSettingsHref } from "@/navigation/settings-pane-navigation";
import {
  buildAgentProfileSettingsRoute,
  buildClientHostSettingsRoute,
  buildProjectSettingsRoute,
  buildProjectsSettingsRoute,
  buildProviderSettingsRoute,
  buildSettingsHostRoute,
  buildSettingsHostSectionRoute,
  buildSettingsRoute,
  buildSettingsSectionRoute,
} from "@/utils/host-routes";

describe("parseSettingsHref", () => {
  it("maps every Settings route builder back to its view", () => {
    expect(parseSettingsHref(buildSettingsRoute())).toEqual({ kind: "root" });
    expect(parseSettingsHref(buildSettingsSectionRoute("hosts"))).toEqual({
      kind: "section",
      section: "hosts",
    });
    expect(parseSettingsHref(buildClientHostSettingsRoute("srv 1"))).toEqual({
      kind: "clientHost",
      serverId: "srv 1",
    });
    expect(parseSettingsHref(buildSettingsHostRoute("srv"))).toEqual({
      kind: "host",
      serverId: "srv",
      section: "daemon",
    });
    expect(parseSettingsHref(buildSettingsHostSectionRoute("srv", "providers"))).toEqual({
      kind: "host",
      serverId: "srv",
      section: "providers",
    });
    expect(parseSettingsHref(buildProjectsSettingsRoute("srv"))).toEqual({
      kind: "host",
      serverId: "srv",
      section: "projects",
    });
    expect(parseSettingsHref(buildProjectSettingsRoute("srv", "prj/1"))).toEqual({
      kind: "project",
      serverId: "srv",
      projectId: "prj/1",
    });
    expect(parseSettingsHref(buildProviderSettingsRoute("srv", "claude"))).toEqual({
      kind: "provider",
      serverId: "srv",
      providerId: "claude",
    });
    expect(parseSettingsHref(buildSettingsHostSectionRoute("srv", "agent-profiles"))).toEqual({
      kind: "host",
      serverId: "srv",
      section: "agent-profiles",
    });
    expect(parseSettingsHref(buildAgentProfileSettingsRoute("srv", "p 1"))).toEqual({
      kind: "agentProfile",
      serverId: "srv",
      profileId: "p 1",
    });
    expect(parseSettingsHref(buildAgentProfileSettingsRoute("srv", null))).toEqual({
      kind: "agentProfile",
      serverId: "srv",
      profileId: null,
    });
  });

  it("leaves plugin routes to the app router: Plugins has its own screen", () => {
    expect(parseSettingsHref("/settings/hosts/srv/plugins")).toBeNull();
    expect(parseSettingsHref("/settings/hosts/srv/plugins/p1")).toBeNull();
    expect(parseSettingsHref("/settings/hosts/srv/plugin-directory/owner/slug")).toBeNull();
  });

  it("leaves routes outside Settings to the app router", () => {
    expect(parseSettingsHref("/schedules")).toBeNull();
    expect(parseSettingsHref("/settings/not-a-section")).toBeNull();
    expect(parseSettingsHref("/h/srv/workspace/wks")).toBeNull();
  });
});
