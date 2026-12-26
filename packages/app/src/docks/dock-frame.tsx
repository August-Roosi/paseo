import { useCallback, useEffect, useMemo, type ReactNode } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import { useTranslation } from "react-i18next";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import Undo2 from "lucide-react-native/icons/undo-2";
import X from "lucide-react-native/icons/x";
import Link2 from "lucide-react-native/icons/link-2";
import Link2Off from "lucide-react-native/icons/link-2-off";
import { PressHighlight } from "@/components/ui/press-highlight";
import { useEdgeResize } from "@/components/resize-handle";
import { ResizableDockFrame } from "@/shell-layout/resizable-dock-frame";
import { ToolbarButton } from "@/components/ui/pane-content-toolbar";
import {
  canFollowWorkspace,
  closeDockTab,
  isAppScopedTarget,
  openFromDock,
  resolveDockWorkspace,
  unpinDockTab,
  type WorkspaceRef,
} from "@/docks/dock-actions";
import { useLastWorkspaceSelection } from "@/stores/navigation-active-workspace-store";
import type { WorkspaceDescriptor } from "@/stores/session-store";
import { useWorkspaceFields } from "@/stores/session-store-hooks";
import { startSidebarDockSync } from "@/docks/sidebar-dock-sync";
import { panelSupportsHost } from "@/panels/panel-manifest";
import { getPanelRegistration } from "@/panels/panel-registry";
import { ensurePanelsRegistered } from "@/panels/register-panels";
import { useDockStore, type DockSide, type DockTab } from "@/stores/dock-store";
import {
  WorkspaceTabIcon,
  WorkspaceTabPresentationResolver,
  type WorkspaceTabPresentation,
} from "@/screens/workspace/workspace-tab-presentation";
import {
  createPaneFocusContextValue,
  PaneFocusProvider,
  PaneProvider,
  type PaneCommands,
  type PaneContextValue,
} from "@/panels/pane-context";
import { RenderErrorBoundary } from "@/components/render-error-boundary";
import {
  parseWorkspaceRef,
  workspaceRef,
  type WorkspaceRef as PaneWorkspaceRef,
} from "@/workspace/ref";
import type { WorkspaceTabDescriptor } from "@/screens/workspace/workspace-tabs-types";
import type { WorkspaceTabTarget } from "@/workspace-tabs/model";

/**
 * pisuhand: global left and right docks around the workspace content. A dock that holds no panes
 * takes no space. See docs/pisuhand/round-2-pinned-panes.md.
 */

const ThemedUndo = withUnistyles(Undo2, (theme) => ({ color: theme.colors.foregroundMuted }));
const ThemedX = withUnistyles(X, (theme) => ({ color: theme.colors.foregroundMuted }));
const ThemedLink = withUnistyles(Link2, (theme) => ({ color: theme.colors.foregroundMuted }));
const ThemedLinkOff = withUnistyles(Link2Off, (theme) => ({ color: theme.colors.foregroundMuted }));

function workspaceLabel(workspace: WorkspaceDescriptor): string {
  return workspace.title || workspace.name;
}

/** The workspace a dock pane shows right now. */
function useDockWorkspace(tab: DockTab): WorkspaceRef {
  const current = useLastWorkspaceSelection();
  return useMemo(() => resolveDockWorkspace(tab, current), [current, tab]);
}

function toDescriptor(tab: DockTab): WorkspaceTabDescriptor {
  return {
    key: tab.tabId,
    tabId: tab.tabId,
    kind: tab.target.kind,
    target: tab.target,
    ...(tab.state !== undefined ? { state: tab.state } : {}),
  };
}

export function DockFrame({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  useEffect(() => startSidebarDockSync(), []);
  const hasLeft = useDockStore((state) => state.docks.left.tabs.length > 0);
  const hasRight = useDockStore((state) => state.docks.right.tabs.length > 0);
  if (!enabled || (!hasLeft && !hasRight)) {
    return <View style={styles.fill}>{children}</View>;
  }
  return (
    <View style={styles.row}>
      {hasLeft ? <DockColumn side="left" /> : null}
      <View style={styles.fill}>{children}</View>
      {hasRight ? <DockColumn side="right" /> : null}
    </View>
  );
}

const MIN_DOCK_WIDTH = 200;
const MIN_MAIN_WIDTH = 400;

function DockColumn({ side }: { side: DockSide }) {
  ensurePanelsRegistered();
  const storedDock = useDockStore((state) => state.docks[side]);
  // A pane whose kind this build cannot render is skipped instead of taking the app down.
  const dock = useMemo(
    () => ({
      ...storedDock,
      tabs: storedDock.tabs.filter((tab) => getPanelRegistration(tab.target.kind)),
    }),
    [storedDock],
  );
  const setWidth = useDockStore((state) => state.setWidth);
  // The workspace keeps at least MIN_MAIN_WIDTH beside the dock.
  const { width: windowWidth } = useWindowDimensions();
  const maxDockWidth = Math.max(MIN_DOCK_WIDTH, windowWidth - MIN_MAIN_WIDTH);
  const clampDockWidth = useCallback(
    (requestedWidth: number) => {
      "worklet";
      return Math.min(maxDockWidth, Math.max(MIN_DOCK_WIDTH, requestedWidth));
    },
    [maxDockWidth],
  );
  const onResize = useCallback((width: number) => setWidth(side, width), [setWidth, side]);
  const resize = useEdgeResize({
    // The left dock grows by its right edge, the right dock by its left edge.
    edge: side === "left" ? "right" : "left",
    width: Math.min(maxDockWidth, Math.max(MIN_DOCK_WIDTH, dock.width)),
    enabled: true,
    clampWidth: clampDockWidth,
    onResize,
  });
  const columnStyle = useMemo(
    () => [styles.column, side === "left" ? styles.columnLeft : styles.columnRight],
    [side],
  );
  const activeTab = dock.tabs.find((tab) => tab.tabId === dock.activeTabId) ?? dock.tabs[0];

  return (
    <ResizableDockFrame
      docked
      resize={resize}
      resizeHandleTestID={`dock-${side}-resize-handle`}
      style={columnStyle}
    >
      <View style={styles.tabStrip} testID={`dock-${side}`}>
        {dock.tabs.map((tab) => (
          <DockTabChip key={tab.tabId} tab={tab} active={tab.tabId === activeTab?.tabId} />
        ))}
      </View>
      <View style={styles.fill}>
        {activeTab ? <DockPane key={activeTab.tabId} tab={activeTab} /> : null}
      </View>
    </ResizableDockFrame>
  );
}

function DockTabChip({ tab, active }: { tab: DockTab; active: boolean }) {
  const descriptor = useMemo(() => toDescriptor(tab), [tab]);
  const workspace = useDockWorkspace(tab);
  return (
    <WorkspaceTabPresentationResolver tab={descriptor} workspace={toPaneWorkspace(workspace)}>
      {(presentation) => <DockTabChipBody tab={tab} active={active} presentation={presentation} />}
    </WorkspaceTabPresentationResolver>
  );
}

function DockTabChipBody({
  tab,
  active,
  presentation,
}: {
  tab: DockTab;
  active: boolean;
  presentation: WorkspaceTabPresentation;
}) {
  const { t } = useTranslation();
  const activate = useCallback(() => useDockStore.getState().activate(tab.tabId), [tab.tabId]);
  const unpin = useCallback(() => unpinDockTab(tab.tabId), [tab.tabId]);
  const close = useCallback(() => closeDockTab(tab.tabId), [tab.tabId]);
  const followable = canFollowWorkspace(tab.target);
  const following = followable && tab.followWorkspace === true;
  const shownWorkspace = useDockWorkspace(tab);
  const toggleFollow = useCallback(
    () => useDockStore.getState().setFollowWorkspace(tab.tabId, !following, shownWorkspace),
    [following, shownWorkspace, tab.tabId],
  );
  // A workspace-bound pane that stays put says which workspace it shows.
  const fixedWorkspaceName = useWorkspaceFields(
    isAppScopedTarget(tab.target) || following ? null : tab.serverId,
    tab.workspaceId,
    workspaceLabel,
  );
  const chipStyle = useMemo(() => [styles.chip, active ? styles.chipActive : null], [active]);
  return (
    <View style={chipStyle} testID={`dock-tab-${tab.tabId}`}>
      <PressHighlight
        style={styles.chipLabel}
        onPress={activate}
        accessibilityRole="tab"
        accessibilityLabel={presentation.tooltip}
      >
        <WorkspaceTabIcon
          presentation={presentation}
          active={active}
          backdrop={active ? "surface1" : "surface0"}
        />
        {active ? (
          <Text style={styles.chipText} numberOfLines={1}>
            {presentation.label}
            {fixedWorkspaceName ? (
              <Text style={styles.chipWorkspace}>{` · ${fixedWorkspaceName}`}</Text>
            ) : null}
          </Text>
        ) : null}
      </PressHighlight>
      {active ? (
        <>
          {followable ? (
            <ToolbarButton
              label={t(
                following
                  ? "workspace.tabs.menu.followWorkspaceOn"
                  : "workspace.tabs.menu.followWorkspaceOff",
              )}
              selected={following}
              onPress={toggleFollow}
              testID={`dock-tab-follow-${tab.tabId}`}
            >
              {following ? <ThemedLink size={14} /> : <ThemedLinkOff size={14} />}
            </ToolbarButton>
          ) : null}
          <ToolbarButton
            label={t("workspace.tabs.menu.unpin")}
            onPress={unpin}
            testID={`dock-tab-unpin-${tab.tabId}`}
          >
            <ThemedUndo size={14} />
          </ToolbarButton>
          <ToolbarButton
            label={t("workspace.tabs.menu.close")}
            onPress={close}
            testID={`dock-tab-close-${tab.tabId}`}
          >
            <ThemedX size={14} />
          </ToolbarButton>
        </>
      ) : null}
    </View>
  );
}

function noop() {}

/** A dock pane is outside any workspace screen; app-wide panes may have no workspace at all. */
function toPaneWorkspace(workspace: WorkspaceRef): PaneWorkspaceRef {
  return (
    parseWorkspaceRef(workspace) ?? workspaceRef(workspace.serverId || "none", "pisuhand-dock")
  );
}

function logDockPaneError(error: unknown, componentStack: string | null | undefined): void {
  console.error("[DockPane] Render failed", error, componentStack);
}

function renderDockPaneError(error: string) {
  return (
    <View style={styles.fill}>
      <Text>{error}</Text>
    </View>
  );
}

const DOCK_PANE_FOCUS = createPaneFocusContextValue({
  isWorkspaceFocused: true,
  isPaneFocused: false,
});

function DockPane({ tab }: { tab: DockTab }) {
  ensurePanelsRegistered();
  const workspace = useDockWorkspace(tab);
  const paneWorkspace = useMemo(() => toPaneWorkspace(workspace), [workspace]);
  const host = panelSupportsHost(tab.target.kind, "explorer") ? "explorer" : "main";

  const commands = useMemo<PaneCommands>(() => {
    const open = (target: WorkspaceTabTarget) => openFromDock(tab, target);
    return {
      openTab: open,
      openPreferredTarget: open,
      openTargetToSide: open,
      closeCurrentTab: () => closeDockTab(tab.tabId),
      retargetCurrentTab: (target) => useDockStore.getState().retarget(tab.tabId, target),
      setCurrentTabState: (state) => useDockStore.getState().setTabState(tab.tabId, state),
      openFileInWorkspace: (request) => openFromDock(tab, { kind: "file", ...request.location }),
      openImportSheet: noop,
    };
  }, [tab]);
  const value = useMemo<PaneContextValue>(
    () => ({ workspace: paneWorkspace, tabId: tab.tabId, paneId: null, host, commands }),
    [commands, host, paneWorkspace, tab.tabId],
  );

  const registration = getPanelRegistration(tab.target.kind);
  if (!registration) return null;
  const Component = registration.component;
  return (
    <PaneProvider value={value} target={tab.target} state={tab.state}>
      <PaneFocusProvider value={DOCK_PANE_FOCUS}>
        <RenderErrorBoundary
          resetKeys={[tab.tabId, tab.target, tab.state]}
          onError={logDockPaneError}
          renderError={renderDockPaneError}
        >
          <Component key={`${paneWorkspace.key}:${tab.tabId}`} />
        </RenderErrorBoundary>
      </PaneFocusProvider>
    </PaneProvider>
  );
}

const styles = StyleSheet.create((theme) => ({
  fill: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
  },
  row: {
    flex: 1,
    flexDirection: "row",
    minHeight: 0,
  },
  column: {
    position: "relative",
    minHeight: 0,
    // ResizableDockFrame grows by default (upstream sizes it from outside); a dock keeps its width.
    flexGrow: 0,
    flexShrink: 0,
    backgroundColor: theme.colors.surface0,
    borderColor: theme.colors.border,
  },
  columnLeft: {
    borderRightWidth: 1,
  },
  columnRight: {
    borderLeftWidth: 1,
  },
  tabStrip: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[1],
    borderBottomWidth: 1,
    borderColor: theme.colors.border,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    minWidth: 0,
    borderRadius: 6,
    paddingLeft: theme.spacing[2],
  },
  chipActive: {
    flexShrink: 1,
    backgroundColor: theme.colors.surface1,
  },
  chipLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    minWidth: 0,
    flexShrink: 1,
    paddingVertical: theme.spacing[1],
    paddingRight: theme.spacing[1],
  },
  chipWorkspace: {
    color: theme.colors.foregroundMuted,
  },
  chipText: {
    flexShrink: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
  },
}));
