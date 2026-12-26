import { describe, expect, it } from "vitest";
import { clampDockWidth, dockTransitions, type DockSide, type DockState } from "./dock-store";

function emptyDocks(): Record<DockSide, DockState> {
  return {
    left: { tabs: [], activeTabId: null, width: 320 },
    right: { tabs: [], activeTabId: null, width: 320 },
  };
}

const pinInput = (side: DockSide) => ({
  side,
  target: { kind: "usage" } as const,
  serverId: "srv",
  workspaceId: "wks",
});

describe("dock transitions", () => {
  it("pins into the chosen side and shows the pinned pane", () => {
    const docks = dockTransitions.pin(emptyDocks(), pinInput("right"), "a", 1);
    expect(docks.left.tabs).toEqual([]);
    expect(docks.right.tabs.map((tab) => tab.tabId)).toEqual(["a"]);
    expect(docks.right.activeTabId).toBe("a");
    expect(docks.right.tabs[0]).toMatchObject({ serverId: "srv", workspaceId: "wks" });
  });

  it("unpinning the shown pane shows its neighbour, and an emptied dock shows nothing", () => {
    let docks = dockTransitions.pin(emptyDocks(), pinInput("left"), "a", 1);
    docks = dockTransitions.pin(docks, pinInput("left"), "b", 2);
    docks = dockTransitions.pin(docks, pinInput("left"), "c", 3);
    docks = { ...docks, left: { ...docks.left, activeTabId: "b" } };

    docks = dockTransitions.unpin(docks, "b");
    expect(docks.left.tabs.map((tab) => tab.tabId)).toEqual(["a", "c"]);
    expect(docks.left.activeTabId).toBe("c");

    docks = dockTransitions.unpin(docks, "c");
    docks = dockTransitions.unpin(docks, "a");
    expect(docks.left).toMatchObject({ tabs: [], activeTabId: null });
  });

  it("keeps the shown pane when another one is unpinned", () => {
    let docks = dockTransitions.pin(emptyDocks(), pinInput("left"), "a", 1);
    docks = dockTransitions.pin(docks, pinInput("left"), "b", 2);
    docks = dockTransitions.unpin(docks, "a");
    expect(docks.left.activeTabId).toBe("b");
  });

  it("ignores unknown tabs", () => {
    const docks = emptyDocks();
    expect(dockTransitions.unpin(docks, "missing")).toBe(docks);
  });
});

describe("clampDockWidth", () => {
  it("keeps widths usable", () => {
    expect(clampDockWidth(10)).toBe(200);
    expect(clampDockWidth(5000)).toBe(900);
    expect(clampDockWidth(Number.NaN)).toBe(320);
    expect(clampDockWidth(333.4)).toBe(333);
  });
});

describe("pinning at the start", () => {
  it("puts the pane first and shows it", () => {
    let docks = dockTransitions.pin(emptyDocks(), pinInput("left"), "a", 1);
    docks = dockTransitions.pin(docks, { ...pinInput("left"), atStart: true }, "b", 2);
    expect(docks.left.tabs.map((tab) => tab.tabId)).toEqual(["b", "a"]);
    expect(docks.left.activeTabId).toBe("b");
  });
});

describe("auto-hide", () => {
  it("survives pinning and unpinning panes", () => {
    let docks = emptyDocks();
    docks = { ...docks, left: { ...docks.left, autoHide: true } };
    docks = dockTransitions.pin(docks, pinInput("left"), "a", 1);
    docks = dockTransitions.unpin(docks, "a");
    expect(docks.left.autoHide).toBe(true);
    expect(docks.right.autoHide).toBeUndefined();
  });
});
