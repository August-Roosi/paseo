import AsyncStorage from "@react-native-async-storage/async-storage";
import type { JsonValue } from "@getpaseo/protocol/agent-types";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";
import { normalizeWorkspaceTabTarget } from "@/workspace-tabs/identity";
import type { WorkspaceTabTarget } from "@/workspace-tabs/model";

/**
 * pisuhand: pinned panes. Docks sit left and right of the workspace content and are global (one
 * set for the whole app, not one per workspace), so a pinned pane stays put while you switch
 * workspaces. See docs/pisuhand/round-2-pinned-panes.md.
 */

export type DockSide = "left" | "right";

export interface DockTab {
  tabId: string;
  target: WorkspaceTabTarget;
  /** The workspace the pane was pinned from; workspace-bound panes keep showing it. */
  serverId: string;
  workspaceId: string;
  state?: JsonValue;
  createdAt: number;
  /** Shows the workspace on screen instead of the one it was pinned from (Files, Changes). */
  followWorkspace?: boolean;
}

export interface DockState {
  tabs: DockTab[];
  activeTabId: string | null;
  width: number;
  /** Hidden until the pointer reaches its window edge, then shown over the workspace. */
  autoHide?: boolean;
}

export const DOCK_DEFAULT_WIDTH = 320;
export const DOCK_MIN_WIDTH = 200;
export const DOCK_MAX_WIDTH = 900;

const EMPTY_DOCK: DockState = { tabs: [], activeTabId: null, width: DOCK_DEFAULT_WIDTH };

export interface PinInput {
  side: DockSide;
  target: WorkspaceTabTarget;
  serverId: string;
  workspaceId: string;
  state?: JsonValue;
  /** Puts the pane first in the dock instead of last. */
  atStart?: boolean;
  followWorkspace?: boolean;
}

interface DockStoreState {
  docks: Record<DockSide, DockState>;
  /** Whether the classic sidebar has been turned into a Workspaces dock pane yet (once). */
  sidebarSeeded: boolean;
  markSidebarSeeded: () => void;
  /** Removes every dock pane of this kind. */
  removeKind: (kind: WorkspaceTabTarget["kind"]) => void;
  /** Adds a pane to a dock and shows it. Returns the dock tab id, or null for a bad target. */
  pin: (input: PinInput) => string | null;
  unpin: (tabId: string) => DockTab | null;
  activate: (tabId: string) => void;
  setTabState: (tabId: string, state: JsonValue | undefined) => void;
  retarget: (tabId: string, target: WorkspaceTabTarget) => void;
  /** Turning following off keeps the pane on `workspace`, the one it shows at that moment. */
  setFollowWorkspace: (
    tabId: string,
    follow: boolean,
    workspace?: { serverId: string; workspaceId: string },
  ) => void;
  setWidth: (side: DockSide, width: number) => void;
  setAutoHide: (side: DockSide, autoHide: boolean) => void;
}

let dockTabCounter = 0;

function createDockTabId(): string {
  dockTabCounter += 1;
  return `dock_${Date.now().toString(36)}_${dockTabCounter}`;
}

export function docksHaveKind(
  docks: Record<DockSide, DockState>,
  kind: WorkspaceTabTarget["kind"],
): boolean {
  return [...docks.left.tabs, ...docks.right.tabs].some((tab) => tab.target.kind === kind);
}

export function clampDockWidth(width: number): number {
  if (!Number.isFinite(width)) return DOCK_DEFAULT_WIDTH;
  return Math.min(DOCK_MAX_WIDTH, Math.max(DOCK_MIN_WIDTH, Math.round(width)));
}

function findSide(docks: Record<DockSide, DockState>, tabId: string): DockSide | null {
  if (docks.left.tabs.some((tab) => tab.tabId === tabId)) return "left";
  if (docks.right.tabs.some((tab) => tab.tabId === tabId)) return "right";
  return null;
}

function updateTab(
  docks: Record<DockSide, DockState>,
  tabId: string,
  update: (tab: DockTab) => DockTab,
): Record<DockSide, DockState> {
  const side = findSide(docks, tabId);
  if (!side) return docks;
  const dock = docks[side];
  return {
    ...docks,
    [side]: { ...dock, tabs: dock.tabs.map((tab) => (tab.tabId === tabId ? update(tab) : tab)) },
  };
}

/** Pure state transitions, exported for tests. */
export const dockTransitions = {
  pin(
    docks: Record<DockSide, DockState>,
    input: PinInput,
    tabId: string,
    now: number,
  ): Record<DockSide, DockState> {
    const dock = docks[input.side];
    const tab: DockTab = {
      tabId,
      target: input.target,
      serverId: input.serverId,
      workspaceId: input.workspaceId,
      ...(input.state !== undefined ? { state: input.state } : {}),
      ...(input.followWorkspace ? { followWorkspace: true } : {}),
      createdAt: now,
    };
    const tabs = input.atStart ? [tab, ...dock.tabs] : [...dock.tabs, tab];
    return { ...docks, [input.side]: { ...dock, tabs, activeTabId: tabId } };
  },
  unpin(docks: Record<DockSide, DockState>, tabId: string): Record<DockSide, DockState> {
    const side = findSide(docks, tabId);
    if (!side) return docks;
    const dock = docks[side];
    const index = dock.tabs.findIndex((tab) => tab.tabId === tabId);
    const tabs = dock.tabs.filter((tab) => tab.tabId !== tabId);
    const neighbour = tabs[Math.min(index, tabs.length - 1)] ?? null;
    const activeTabId = dock.activeTabId === tabId ? (neighbour?.tabId ?? null) : dock.activeTabId;
    return { ...docks, [side]: { ...dock, tabs, activeTabId } };
  },
};

const DockTabSchema = z.object({
  tabId: z.string(),
  target: z.custom<WorkspaceTabTarget>(
    (value) => typeof value === "object" && value !== null && "kind" in value,
  ),
  serverId: z.string(),
  workspaceId: z.string(),
  state: z.custom<JsonValue>().optional(),
  createdAt: z.number(),
  followWorkspace: z.boolean().optional(),
});

const DockStateSchema = z.object({
  tabs: z.array(DockTabSchema),
  activeTabId: z.string().nullable(),
  width: z.number(),
  autoHide: z.boolean().optional(),
});

const DockPersistedStateSchema = z.object({
  docks: z.object({ left: DockStateSchema, right: DockStateSchema }),
  sidebarSeeded: z.boolean().optional(),
});

/** Drops tabs whose target this build no longer understands. */
function sanitizeDock(dock: DockState): DockState {
  const tabs = dock.tabs.flatMap((tab) => {
    const target = normalizeWorkspaceTabTarget(tab.target);
    return target ? [{ ...tab, target }] : [];
  });
  const activeTabId = tabs.some((tab) => tab.tabId === dock.activeTabId)
    ? dock.activeTabId
    : (tabs[0]?.tabId ?? null);
  return {
    tabs,
    activeTabId,
    width: clampDockWidth(dock.width),
    ...(dock.autoHide ? { autoHide: true } : {}),
  };
}

export const useDockStore = create<DockStoreState>()(
  persist(
    (set, get) => ({
      docks: { left: EMPTY_DOCK, right: EMPTY_DOCK },
      sidebarSeeded: false,
      markSidebarSeeded: () => set({ sidebarSeeded: true }),
      removeKind: (kind) =>
        set((state) => {
          let docks = state.docks;
          for (const side of ["left", "right"] as const) {
            for (const tab of docks[side].tabs) {
              if (tab.target.kind === kind) docks = dockTransitions.unpin(docks, tab.tabId);
            }
          }
          return docks === state.docks ? state : { docks };
        }),
      pin: (input) => {
        const target = normalizeWorkspaceTabTarget(input.target);
        if (!target) return null;
        const tabId = createDockTabId();
        set((state) => ({
          docks: dockTransitions.pin(state.docks, { ...input, target }, tabId, Date.now()),
        }));
        return tabId;
      },
      unpin: (tabId) => {
        const { docks } = get();
        const side = findSide(docks, tabId);
        const tab = side ? (docks[side].tabs.find((entry) => entry.tabId === tabId) ?? null) : null;
        if (tab) set({ docks: dockTransitions.unpin(docks, tabId) });
        return tab;
      },
      activate: (tabId) =>
        set((state) => {
          const side = findSide(state.docks, tabId);
          if (!side) return state;
          return {
            docks: { ...state.docks, [side]: { ...state.docks[side], activeTabId: tabId } },
          };
        }),
      setTabState: (tabId, tabState) =>
        set((state) => ({
          docks: updateTab(state.docks, tabId, (tab) => {
            const next = { ...tab };
            if (tabState === undefined) delete next.state;
            else next.state = tabState;
            return next;
          }),
        })),
      retarget: (tabId, target) => {
        const normalized = normalizeWorkspaceTabTarget(target);
        if (!normalized) return;
        set((state) => ({
          docks: updateTab(state.docks, tabId, (tab) => ({ ...tab, target: normalized })),
        }));
      },
      setFollowWorkspace: (tabId, follow, workspace) =>
        set((state) => ({
          docks: updateTab(state.docks, tabId, (tab) => ({
            ...tab,
            ...(workspace && !follow ? workspace : {}),
            followWorkspace: follow,
          })),
        })),
      setWidth: (side, width) =>
        set((state) => ({
          docks: { ...state.docks, [side]: { ...state.docks[side], width: clampDockWidth(width) } },
        })),
      setAutoHide: (side, autoHide) =>
        set((state) => ({
          docks: { ...state.docks, [side]: { ...state.docks[side], autoHide } },
        })),
    }),
    {
      name: "pisuhand-dock-state",
      version: 1,
      storage: createValidatedPersistStorage(AsyncStorage, DockPersistedStateSchema),
      partialize: (state) => ({ docks: state.docks, sidebarSeeded: state.sidebarSeeded }),
      merge: (persisted, current) => {
        const parsed = DockPersistedStateSchema.safeParse(persisted);
        if (!parsed.success) return current;
        return {
          ...current,
          sidebarSeeded: parsed.data.sidebarSeeded ?? false,
          docks: {
            left: sanitizeDock(parsed.data.docks.left),
            right: sanitizeDock(parsed.data.docks.right),
          },
        };
      },
    },
  ),
);
