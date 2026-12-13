import { getLastWorkspaceSelection } from "@/stores/navigation-active-workspace-store";
import { docksHaveKind, useDockStore } from "@/stores/dock-store";
import { usePanelStore } from "@/stores/panel-store";

/**
 * pisuhand: on wide layouts the classic left sidebar is replaced by a Workspaces pane in a dock.
 * Upstream's "sidebar open" flag (`desktop.agentListOpen`) keeps working as the switch for it, so
 * the sidebar button, its shortcut and the command center toggle the pane:
 *
 * - flag turned on  → a Workspaces pane is added to the left dock (unless a dock has one);
 * - flag turned off → Workspaces panes leave the docks;
 * - the last Workspaces pane leaves the docks (closed, unpinned) → the flag turns off;
 * - a Workspaces pane is pinned → the flag turns on.
 *
 * The first run turns an open classic sidebar into the pane, once.
 */

const KIND = "workspaces" as const;

function docksHaveWorkspaces(): boolean {
  return docksHaveKind(useDockStore.getState().docks, KIND);
}

function pinWorkspacesPane(): void {
  const selection = getLastWorkspaceSelection();
  useDockStore.getState().pin({
    side: "left",
    target: { kind: KIND },
    serverId: selection?.serverId ?? "",
    workspaceId: selection?.workspaceId ?? "",
    atStart: true,
  });
}

function setSidebarFlag(open: boolean): void {
  const panels = usePanelStore.getState();
  if (panels.desktop.agentListOpen === open) return;
  if (open) panels.openDesktopAgentList();
  else panels.closeDesktopAgentList();
}

function reconcileOnStart(): void {
  const dock = useDockStore.getState();
  if (!dock.sidebarSeeded) {
    if (usePanelStore.getState().desktop.agentListOpen && !docksHaveWorkspaces()) {
      pinWorkspacesPane();
    }
    dock.markSidebarSeeded();
    return;
  }
  setSidebarFlag(docksHaveWorkspaces());
}

function whenHydrated(callback: () => void): () => void {
  let cancelled = false;
  const stores = [useDockStore.persist, usePanelStore.persist];
  const check = () => {
    if (!cancelled && stores.every((store) => store.hasHydrated())) {
      cancelled = true;
      callback();
    }
  };
  const unsubscribers = stores.map((store) => store.onFinishHydration(check));
  check();
  return () => {
    cancelled = true;
    for (const unsubscribe of unsubscribers) unsubscribe();
  };
}

/** Starts keeping the sidebar flag and the docks in step. Returns a stop function. */
export function startSidebarDockSync(): () => void {
  let unsubscribePanels: (() => void) | null = null;
  let unsubscribeDocks: (() => void) | null = null;
  const stopWaiting = whenHydrated(() => {
    reconcileOnStart();
    unsubscribePanels = usePanelStore.subscribe((state, previous) => {
      const open = state.desktop.agentListOpen;
      if (open === previous.desktop.agentListOpen || open === docksHaveWorkspaces()) return;
      if (open) pinWorkspacesPane();
      else useDockStore.getState().removeKind(KIND);
    });
    unsubscribeDocks = useDockStore.subscribe((state, previous) => {
      if (state.docks === previous.docks) return;
      setSidebarFlag(docksHaveKind(state.docks, KIND));
    });
  });
  return () => {
    stopWaiting();
    unsubscribePanels?.();
    unsubscribeDocks?.();
  };
}
