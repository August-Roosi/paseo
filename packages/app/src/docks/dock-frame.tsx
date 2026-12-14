import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { Gesture } from "react-native-gesture-handler";
import { useTranslation } from "react-i18next";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import Undo2 from "lucide-react-native/icons/undo-2";
import X from "lucide-react-native/icons/x";
import Link2 from "lucide-react-native/icons/link-2";
import Link2Off from "lucide-react-native/icons/link-2-off";
import { PressHighlight } from "@/components/ui/press-highlight";
import { SidebarResizeHandle } from "@/components/sidebar-resize-handle";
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
  buildWorkspacePaneContentModel,
  WorkspacePaneContent,
} from "@/screens/workspace/workspace-pane-content";
import type { WorkspaceTabDescriptor } from "@/screens/workspace/workspace-tabs-types";
import type { WorkspaceTabTarget } from "@/workspace-tabs/model";
import type { WorkspaceFileOpenRequest } from "@/workspace/file-open";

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
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [resizePressed, setResizePressed] = useState(false);
  const direction = side === "left" ? 1 : -1;

  const resizeGesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .hitSlop({ left: 8, right: 8, top: 0, bottom: 0 })
        .onBegin(() => setResizePressed(true))
        .onUpdate((event) => setDragWidth(dock.width + direction * event.translationX))
        .onEnd((event) => setWidth(side, dock.width + direction * event.translationX))
        .onFinalize(() => {
          setDragWidth(null);
          setResizePressed(false);
        }),
    [direction, dock.width, setWidth, side],
  );

  const width = Math.max(200, dragWidth ?? dock.width);
  const columnStyle = useMemo(
    () => [styles.column, side === "left" ? styles.columnLeft : styles.columnRight, { width }],
    [side, width],
  );
  const activeTab = dock.tabs.find((tab) => tab.tabId === dock.activeTabId) ?? dock.tabs[0];

  return (
    <View style={columnStyle} testID={`dock-${side}`}>
      <View style={styles.tabStrip}>
        {dock.tabs.map((tab) => (
          <DockTabChip key={tab.tabId} tab={tab} active={tab.tabId === activeTab?.tabId} />
        ))}
      </View>
      <View style={styles.fill}>
        {activeTab ? <DockPane key={activeTab.tabId} tab={activeTab} /> : null}
      </View>
      <SidebarResizeHandle
        edge={side === "left" ? "right" : "left"}
        gesture={resizeGesture}
        pressed={resizePressed}
        testID={`dock-${side}-resize-handle`}
      />
    </View>
  );
}

function DockTabChip({ tab, active }: { tab: DockTab; active: boolean }) {
  const descriptor = useMemo(() => toDescriptor(tab), [tab]);
  const workspace = useDockWorkspace(tab);
  return (
    <WorkspaceTabPresentationResolver
      tab={descriptor}
      serverId={workspace.serverId}
      workspaceId={workspace.workspaceId}
    >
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

function DockPane({ tab }: { tab: DockTab }) {
  const descriptor = useMemo(() => toDescriptor(tab), [tab]);
  const workspace = useDockWorkspace(tab);
  const host = panelSupportsHost(tab.target.kind, "explorer") ? "explorer" : "main";

  const openTarget = useCallback((target: WorkspaceTabTarget) => openFromDock(tab, target), [tab]);
  const closeCurrent = useCallback(() => closeDockTab(tab.tabId), [tab.tabId]);
  const retarget = useCallback(
    (target: WorkspaceTabTarget) => useDockStore.getState().retarget(tab.tabId, target),
    [tab.tabId],
  );
  const setState = useCallback(
    (state: DockTab["state"]) => useDockStore.getState().setTabState(tab.tabId, state),
    [tab.tabId],
  );
  const openFile = useCallback(
    (request: WorkspaceFileOpenRequest) => openFromDock(tab, { kind: "file", ...request.location }),
    [tab],
  );

  const content = useMemo(
    () =>
      buildWorkspacePaneContentModel({
        tab: descriptor,
        normalizedServerId: workspace.serverId,
        normalizedWorkspaceId: workspace.workspaceId,
        host,
        onOpenTab: openTarget,
        onOpenPreferredTarget: openTarget,
        onOpenTargetToSide: openTarget,
        onCloseCurrentTab: closeCurrent,
        onRetargetCurrentTab: retarget,
        onSetCurrentTabState: setState,
        onOpenWorkspaceFile: openFile,
        onOpenImportSheet: noop,
      }),
    [closeCurrent, descriptor, host, openFile, openTarget, retarget, setState, workspace],
  );

  return <WorkspacePaneContent content={content} isWorkspaceFocused isPaneFocused={false} />;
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
