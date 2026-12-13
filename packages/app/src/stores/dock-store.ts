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
}

export interface DockState {
  tabs: DockTab[];
  activeTabId: string | null;
  width: number;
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
}

interface DockStoreState {
  docks: Record<DockSide, DockState>;
  /** Adds a pane to a dock and shows it. Returns the dock tab id, or null for a bad target. */
  pin: (input: PinInput) => string | null;
  unpin: (tabId: string) => DockTab | null;
  activate: (tabId: string) => void;
  setTabState: (tabId: string, state: JsonValue | undefined) => void;
  retarget: (tabId: string, target: WorkspaceTabTarget) => void;
  setWidth: (side: DockSide, width: number) => void;
}

let dockTabCounter = 0;

function createDockTabId(): string {
  dockTabCounter += 1;
  return `dock_${Date.now().toString(36)}_${dockTabCounter}`;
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
      createdAt: now,
    };
    return { ...docks, [input.side]: { ...dock, tabs: [...dock.tabs, tab], activeTabId: tabId } };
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
});

const DockStateSchema = z.object({
  tabs: z.array(DockTabSchema),
  activeTabId: z.string().nullable(),
  width: z.number(),
});

const DockPersistedStateSchema = z.object({
  docks: z.object({ left: DockStateSchema, right: DockStateSchema }),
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
  return { tabs, activeTabId, width: clampDockWidth(dock.width) };
}

export const useDockStore = create<DockStoreState>()(
  persist(
    (set, get) => ({
      docks: { left: EMPTY_DOCK, right: EMPTY_DOCK },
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
      setWidth: (side, width) =>
        set((state) => ({
          docks: { ...state.docks, [side]: { ...state.docks[side], width: clampDockWidth(width) } },
        })),
    }),
    {
      name: "pisuhand-dock-state",
      version: 1,
      storage: createValidatedPersistStorage(AsyncStorage, DockPersistedStateSchema),
      partialize: (state) => ({ docks: state.docks }),
      merge: (persisted, current) => {
        const parsed = DockPersistedStateSchema.safeParse(persisted);
        if (!parsed.success) return current;
        return {
          ...current,
          docks: {
            left: sanitizeDock(parsed.data.docks.left),
            right: sanitizeDock(parsed.data.docks.right),
          },
        };
      },
    },
  ),
);
