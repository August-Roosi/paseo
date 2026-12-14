import { describe, expect, it } from "vitest";
import type { DockTab } from "@/stores/dock-store";
import { canFollowWorkspace, resolveDockWorkspace } from "./dock-actions";

function dockTab(overrides: Partial<DockTab>): DockTab {
  return {
    tabId: "d",
    target: { kind: "files" },
    serverId: "srv",
    workspaceId: "pinned",
    createdAt: 0,
    ...overrides,
  };
}

const current = { serverId: "srv", workspaceId: "current" };

describe("resolveDockWorkspace", () => {
  it("keeps a workspace-bound pane on the workspace it was pinned from", () => {
    const tab = dockTab({ target: { kind: "terminal", terminalId: "t" } });
    expect(resolveDockWorkspace(tab, current).workspaceId).toBe("pinned");
  });

  it("lets Files and Changes follow the workspace on screen when asked", () => {
    expect(resolveDockWorkspace(dockTab({ followWorkspace: true }), current).workspaceId).toBe(
      "current",
    );
    expect(resolveDockWorkspace(dockTab({ followWorkspace: false }), current).workspaceId).toBe(
      "pinned",
    );
  });

  it("never lets other kinds follow, even with the flag set", () => {
    const tab = dockTab({ target: { kind: "agent", agentId: "a" }, followWorkspace: true });
    expect(resolveDockWorkspace(tab, current).workspaceId).toBe("pinned");
  });

  it("shows app-wide panes for the workspace on screen", () => {
    expect(resolveDockWorkspace(dockTab({ target: { kind: "usage" } }), current).workspaceId).toBe(
      "current",
    );
  });

  it("falls back to the pinned workspace when none is on screen", () => {
    expect(resolveDockWorkspace(dockTab({ followWorkspace: true }), null).workspaceId).toBe(
      "pinned",
    );
  });
});

describe("canFollowWorkspace", () => {
  it("is offered for Files and Changes only", () => {
    expect(canFollowWorkspace({ kind: "files" })).toBe(true);
    expect(canFollowWorkspace({ kind: "changes_tree" })).toBe(true);
    expect(canFollowWorkspace({ kind: "file", path: "a" })).toBe(false);
  });
});
