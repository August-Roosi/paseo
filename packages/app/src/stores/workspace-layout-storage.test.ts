import { describe, expect, it } from "vitest";
import { WorkspaceLayoutPersistedStateSchema } from "./workspace-layout-storage";

function persistedLayoutWith(targets: object[]) {
  const tabs = targets.map((target, index) => ({ tabId: `t${index}`, target, createdAt: index }));
  return {
    layoutByWorkspace: {
      "srv:wks": {
        root: {
          kind: "pane",
          pane: {
            id: "main",
            tabIds: tabs.map((tab) => tab.tabId),
            focusedTabId: tabs[0]?.tabId ?? null,
            tabs,
          },
        },
        focusedPaneId: "main",
      },
    },
  };
}

describe("workspace layout storage", () => {
  // pisuhand: a stored layout that fails this schema is thrown away whole on reload.
  it("keeps Files instances and app-wide panes", () => {
    const parsed = WorkspaceLayoutPersistedStateSchema.safeParse(
      persistedLayoutWith([
        { kind: "files", instanceId: "abc" },
        { kind: "files" },
        { kind: "usage" },
        { kind: "workspaces" },
        { kind: "schedules" },
        { kind: "settings" },
        { kind: "hosts" },
      ]),
    );
    expect(parsed.success).toBe(true);
  });
});
