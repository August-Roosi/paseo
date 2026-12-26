import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import { useTranslation } from "react-i18next";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import Undo2 from "lucide-react-native/icons/undo-2";
import X from "lucide-react-native/icons/x";
import Link2 from "lucide-react-native/icons/link-2";
import Link2Off from "lucide-react-native/icons/link-2-off";
import Pin from "lucide-react-native/icons/pin";
import PinOff from "lucide-react-native/icons/pin-off";
import { PressHighlight } from "@/components/ui/press-highlight";
import { WINDOW_NO_DRAG_DATASET } from "@/components/desktop/titlebar-drag-region";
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
const ThemedPin = withUnistyles(Pin, (theme) => ({ color: theme.colors.foregroundMuted }));
const ThemedPinOff = withUnistyles(PinOff, (theme) => ({ color: theme.colors.foregroundMuted }));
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
  const leftAutoHide = useDockStore((state) => state.docks.left.autoHide === true);
  const rightAutoHide = useDockStore((state) => state.docks.right.autoHide === true);
  if (!enabled || (!hasLeft && !hasRight)) {
    return <View style={styles.fill}>{children}</View>;
  }
  return (
    <View style={styles.row}>
      {hasLeft && !leftAutoHide ? <DockColumn side="left" /> : null}
      <View style={styles.fill}>{children}</View>
      {hasRight && !rightAutoHide ? <DockColumn side="right" /> : null}
      {hasLeft && leftAutoHide ? <AutoHideDock side="left" /> : null}
      {hasRight && rightAutoHide ? <AutoHideDock side="right" /> : null}
    </View>
  );
}

const HIDE_DELAY_MS = 400;
/** How far outside the dock the pointer may stray before it starts to hide. */
const HIDE_MARGIN_PX = 24;

/**
 * An auto-hide dock: a thin strip on the window edge shows it over the workspace when the pointer
 * reaches it, and it hides again once the pointer has been more than HIDE_MARGIN_PX outside it for
 * HIDE_DELAY_MS. It stays mounted while hidden, so its panes keep their state. Held open while its
 * edge is dragged.
 *
 * Hiding follows the pointer's position on the document, not pointerleave: the overlay floats over
 * the titlebar drag region, and Electron hit-tests drag regions before the DOM, so crossing one
 * fires a leave although the pointer is still over the dock. The whole dock is also marked
 * no-drag, so its tab strip and buttons stay clickable there.
 */
function AutoHideDock({ side }: { side: DockSide }) {
  const [revealed, setRevealed] = useState(false);
  const overlayRef = useRef<View>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const cancel = useCallback(() => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const hideSoon = useCallback(() => {
    if (timer.current !== null) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      if (!held.current) setRevealed(false);
    }, HIDE_DELAY_MS);
  }, []);
  const reveal = useCallback(() => {
    cancel();
    setRevealed(true);
  }, [cancel]);
  useEffect(() => {
    if (!revealed || typeof document === "undefined") return;
    const onMove = (event: PointerEvent) => {
      const node = overlayRef.current as unknown as HTMLElement | null;
      if (!node || typeof node.getBoundingClientRect !== "function") return;
      const rect = node.getBoundingClientRect();
      const near =
        event.clientX >= rect.left - HIDE_MARGIN_PX &&
        event.clientX <= rect.right + HIDE_MARGIN_PX &&
        event.clientY >= rect.top - HIDE_MARGIN_PX &&
        event.clientY <= rect.bottom + HIDE_MARGIN_PX;
      if (near) cancel();
      else hideSoon();
    };
    document.addEventListener("pointermove", onMove, { capture: true, passive: true });
    return () => document.removeEventListener("pointermove", onMove, { capture: true });
  }, [revealed, cancel, hideSoon]);
  const onResizeHeld = useCallback(
    (isHeld: boolean) => {
      held.current = isHeld;
      if (isHeld) cancel();
    },
    [cancel],
  );
  useEffect(() => cancel, [cancel]);
  const edge = side === "left" ? styles.edgeLeft : styles.edgeRight;
  const overlayStyle = useMemo(
    () => [styles.overlay, edge, revealed ? null : styles.hidden],
    [edge, revealed],
  );
  return (
    <>
      <View
        style={[styles.revealStrip, edge]}
        onPointerEnter={reveal}
        dataSet={WINDOW_NO_DRAG_DATASET}
        testID={`dock-${side}-reveal`}
      />
      <View
        ref={overlayRef}
        style={overlayStyle}
        dataSet={WINDOW_NO_DRAG_DATASET}
        testID={`dock-${side}-overlay`}
      >
        <DockColumn side={side} onResizeHeld={onResizeHeld} />
      </View>
    </>
  );
}

const MIN_DOCK_WIDTH = 200;
/** The dock's resize handle reaches this far past its edge, so it is easy to grab. */
const DOCK_HANDLE_OUTSET = 8;
const MIN_MAIN_WIDTH = 400;

function DockColumn({
  side,
  onResizeHeld,
}: {
  side: DockSide;
  /** An auto-hide dock stays open while its edge is held. */
  onResizeHeld?: (held: boolean) => void;
}) {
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
  useEffect(() => onResizeHeld?.(resize.pressed), [onResizeHeld, resize.pressed]);
  const { t } = useTranslation();
  const autoHide = storedDock.autoHide === true;
  const toggleAutoHide = useCallback(
    () => useDockStore.getState().setAutoHide(side, !autoHide),
    [autoHide, side],
  );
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
      resizeHandleOutset={DOCK_HANDLE_OUTSET}
      style={columnStyle}
    >
      <View style={styles.tabStrip} testID={`dock-${side}`}>
        {dock.tabs.map((tab) => (
          <DockTabChip key={tab.tabId} tab={tab} active={tab.tabId === activeTab?.tabId} />
        ))}
        <View style={styles.fill} />
        <ToolbarButton
          label={t(autoHide ? "workspace.tabs.menu.autoHideOn" : "workspace.tabs.menu.autoHideOff")}
          selected={!autoHide}
          onPress={toggleAutoHide}
          testID={`dock-${side}-auto-hide`}
        >
          {autoHide ? <ThemedPinOff size={14} /> : <ThemedPin size={14} />}
        </ToolbarButton>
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
    position: "relative",
    flex: 1,
    flexDirection: "row",
    minHeight: 0,
  },
  revealStrip: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 6,
    zIndex: 30,
  },
  overlay: {
    position: "absolute",
    top: 0,
    bottom: 0,
    // Row, so the dock's own width applies and it still fills the height.
    flexDirection: "row",
    zIndex: 31,
    boxShadow: "0 0 24px rgba(0, 0, 0, 0.18)",
  },
  hidden: {
    display: "none",
  },
  edgeLeft: {
    left: 0,
  },
  edgeRight: {
    right: 0,
  },
  column: {
    position: "relative",
    // Above the workspace beside it, so the resize handle's outset past the edge gets the pointer.
    zIndex: 1,
    minHeight: 0,
    // ResizableDockFrame grows by default (upstream sizes it from outside); a dock keeps its width.
    flexGrow: 0,
    flexShrink: 0,
    // flex: 1 also sets the basis to 0%, which would win over the dock's width.
    flexBasis: "auto",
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
