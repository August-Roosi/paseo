import {
  getLastWorkspaceSelection,
  navigateToWorkspace,
} from "@/stores/navigation-active-workspace-store";
import { useDockStore, type DockSide, type DockTab } from "@/stores/dock-store";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { buildWorkspaceTabPersistenceKey, type WorkspaceTabTarget } from "@/workspace-tabs/model";

/**
 * pisuhand: moving panes between the per-workspace layout and the global docks.
 * See docs/pisuhand/round-2-pinned-panes.md.
 */

/** Panes that show the same thing in every workspace. */
const APP_SCOPED_KINDS: ReadonlySet<WorkspaceTabTarget["kind"]> = new Set([
  "usage",
  "workspaces",
  "schedules",
  "settings",
  "hosts",
]);

export function isAppScopedTarget(target: WorkspaceTabTarget): boolean {
  return APP_SCOPED_KINDS.has(target.kind);
}

interface WorkspaceRef {
  serverId: string;
  workspaceId: string;
}

/** Moves a tab out of its workspace layout into a dock, keeping its pane state. */
export function pinWorkspaceTab(input: WorkspaceRef & { tabId: string; side: DockSide }): boolean {
  const workspaceKey = buildWorkspaceTabPersistenceKey(input);
  if (!workspaceKey) return false;
  const layout = useWorkspaceLayoutStore.getState();
  const tab = layout.getWorkspaceTabs(workspaceKey).find((entry) => entry.tabId === input.tabId);
  if (!tab) return false;
  const dockTabId = useDockStore.getState().pin({
    side: input.side,
    target: tab.target,
    serverId: input.serverId,
    workspaceId: input.workspaceId,
    state: tab.state,
  });
  if (!dockTabId) return false;
  layout.closeTab(workspaceKey, tab.tabId);
  return true;
}

/**
 * The workspace a dock pane opens things in: app-wide panes use the workspace on screen, the rest
 * keep the workspace they were pinned from.
 */
function resolveDockWorkspace(tab: DockTab): WorkspaceRef {
  if (isAppScopedTarget(tab.target)) {
    const current = getLastWorkspaceSelection();
    if (current) return current;
  }
  return { serverId: tab.serverId, workspaceId: tab.workspaceId };
}

/** Opens a target from a dock pane in a workspace layout, switching workspace when needed. */
export function openFromDock(
  tab: DockTab,
  target: WorkspaceTabTarget,
  state?: DockTab["state"],
): void {
  const workspace = resolveDockWorkspace(tab);
  const workspaceKey = buildWorkspaceTabPersistenceKey(workspace);
  if (!workspaceKey) return;
  useWorkspaceLayoutStore.getState().openTab({
    workspaceKey,
    target,
    intent: "reveal",
    ...(state !== undefined ? { state } : {}),
  });
  const current = getLastWorkspaceSelection();
  if (current?.serverId !== workspace.serverId || current.workspaceId !== workspace.workspaceId) {
    navigateToWorkspace(workspace);
  }
}

/** Moves a dock pane back into a workspace layout. */
export function unpinDockTab(tabId: string): void {
  const tab = useDockStore.getState().unpin(tabId);
  if (tab) openFromDock(tab, tab.target, tab.state);
}

export function closeDockTab(tabId: string): void {
  useDockStore.getState().unpin(tabId);
}
