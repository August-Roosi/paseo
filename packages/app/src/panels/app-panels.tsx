import { useCallback, useMemo } from "react";
import { ScrollView, View } from "react-native";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import Server from "lucide-react-native/icons/server";
import Settings from "lucide-react-native/icons/settings";
import { z } from "zod";
import { router } from "expo-router";
import { buildPluginsRoute } from "@/utils/host-routes";
import FolderTree from "lucide-react-native/icons/folder-tree";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useTranslation } from "react-i18next";
import { SidebarFooter, SidebarWorkspaceBody } from "@/components/left-sidebar";
import { SidebarCalloutSlot } from "@/components/sidebar-callout-slot";
import { useOpenNewWorkspace } from "@/components/sidebar/sidebar-nav-rows";
import { PaneContentToolbar, ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { useAddHost } from "@/hosts/add-host";
import { useEnableBuiltInDaemonOption } from "@/desktop/hooks/use-enable-built-in-daemon-option";
import { ClientHostDetailPage, ClientHostsSection } from "@/screens/settings/client-hosts-page";
import { usePaneContext } from "@/panels/pane-context";
import { useKeyboardShortcutsStore } from "@/stores/keyboard-shortcuts-store";
import { SidebarListTopScrimProvider } from "@/components/sidebar/sidebar-list-scroll";
import { SidebarModelProvider } from "@/components/sidebar/workspaces/model";
import { HostRouteBootstrapBoundary } from "@/components/host-route-bootstrap-boundary";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useImportSession } from "@/hooks/use-import-session";
import type { SettingsView } from "@/navigation/settings-navigation";
import { SettingsPaneNavigatorProvider } from "@/navigation/settings-pane-navigation";
import { usePanelState } from "@/panels/use-panel-state";
import SettingsScreen from "@/screens/settings-screen";
import { useOpenAddProject } from "@/hooks/use-open-add-project";
import { definePanel, type PanelPresentation } from "@/panels/panel-registry";
import { SchedulesScreenContent } from "@/screens/schedules-screen";
import { builtinSidebarNavIcon, builtinSidebarNavLabelKey } from "@/sidebar-nav";

/**
 * pisuhand: app-wide UI as ordinary panes. These panes do not depend on the workspace they are
 * opened in; see docs/pisuhand/round-2-pinned-panes.md.
 */

const ThemedFolderTree = withUnistyles(FolderTree);
const ThemedCalendarClock = withUnistyles(CalendarClock);

const workspacesPresentation = {
  label: (t) => t("shell.commandCenter.workspaces"),
  subtitle: (t) => t("shell.commandCenter.workspaces"),
  tooltip: (t) => t("shell.commandCenter.workspaces"),
  icon: ThemedFolderTree,
} satisfies PanelPresentation;

const ThemedSettings = withUnistyles(Settings);
const ThemedServer = withUnistyles(Server);

const settingsPresentation = {
  label: (t) => t("sidebar.actions.settings"),
  subtitle: (t) => t("sidebar.actions.settings"),
  tooltip: (t) => t("sidebar.actions.settings"),
  icon: ThemedSettings,
} satisfies PanelPresentation;

const hostsPresentation = {
  label: (t) => t("sidebar.actions.hosts"),
  subtitle: (t) => t("sidebar.actions.hosts"),
  tooltip: (t) => t("sidebar.actions.hosts"),
  icon: ThemedServer,
} satisfies PanelPresentation;

const schedulesPresentation = {
  label: (t) => t(builtinSidebarNavLabelKey("schedules")),
  subtitle: (t) => t(builtinSidebarNavLabelKey("schedules")),
  tooltip: (t) => t(builtinSidebarNavLabelKey("schedules")),
  icon: ThemedCalendarClock,
} satisfies PanelPresentation;

function noop(): void {}

/** The left sidebar as a pane: search and new workspace, the workspace list, the footer. */
function WorkspacesPanel() {
  const { t } = useTranslation();
  const { openTab } = usePaneContext().commands;
  const openProjectPicker = useOpenAddProject();
  const { open: openImportSession, sheet: importSessionSheet } = useImportSession();
  const setCommandCenterOpen = useKeyboardShortcutsStore((state) => state.setCommandCenterOpen);
  const handleAddHost = useAddHost();
  const handleNewWorkspace = useOpenNewWorkspace(noop);
  const handleAddProject = useCallback(() => {
    void openProjectPicker();
  }, [openProjectPicker]);
  const handleSearch = useCallback(() => setCommandCenterOpen(true), [setCommandCenterOpen]);
  const handleArchived = useCallback(
    () => setCommandCenterOpen(true, { tab: "archived" }),
    [setCommandCenterOpen],
  );
  // Footer destinations open as panes beside the list instead of replacing the route.
  const openSchedules = useCallback(() => openTab({ kind: "schedules" }), [openTab]);
  const openSettings = useCallback(() => openTab({ kind: "settings" }), [openTab]);
  const openHosts = useCallback(() => openTab({ kind: "hosts" }), [openTab]);
  // Plugins is its own screen upstream, not a pane.
  const openPlugins = useCallback(() => router.push(buildPluginsRoute()), []);
  const labels = useMemo(
    () => ({
      addProject: t("sidebar.actions.addProject"),
      archived: t("sidebar.archived.title"),
      hosts: t("sidebar.actions.hosts"),
      plugins: t("sidebar.plugins.title"),
      schedules: t(builtinSidebarNavLabelKey("schedules")),
      settings: t("sidebar.actions.settings"),
      searchHosts: t("sidebar.host.searchPlaceholder"),
      usage: t(builtinSidebarNavLabelKey("usage")),
    }),
    [t],
  );
  return (
    <View style={styles.container} testID="workspaces-panel">
      <PaneContentToolbar style={styles.toolbar}>
        <View style={styles.toolbarSpacer} />
        <ToolbarButton
          label={t(builtinSidebarNavLabelKey("search"))}
          onPress={handleSearch}
          testID="workspaces-panel-search"
        >
          <ThemedSearchIcon size={14} />
        </ToolbarButton>
        <ToolbarButton
          label={t(builtinSidebarNavLabelKey("new-workspace"))}
          onPress={handleNewWorkspace}
          testID="workspaces-panel-new-workspace"
        >
          <ThemedNewWorkspaceIcon size={14} />
        </ToolbarButton>
      </PaneContentToolbar>
      {/* Its own model: the sidebar's provider only wraps the sidebar itself. */}
      <SidebarModelProvider active>
        <SidebarListTopScrimProvider height={0}>
          <SidebarWorkspaceBody
            active
            closeSidebar={noop}
            leading={null}
            onAddProject={handleAddProject}
            onImportSession={openImportSession}
          />
        </SidebarListTopScrimProvider>
      </SidebarModelProvider>
      {/* Update and other app notices: upstream draws them in the sidebar this pane replaces. */}
      <SidebarCalloutSlot />
      <SidebarFooter
        handleOpenProject={handleAddProject}
        handleArchived={handleArchived}
        handlePlugins={openPlugins}
        handleSchedules={openSchedules}
        handleSettings={openSettings}
        labels={labels}
        handleAddHost={handleAddHost}
        handleManageHosts={openHosts}
        handleOpenHostSettings={openHosts}
      />
      {importSessionSheet}
    </View>
  );
}

const ThemedSearchIcon = withUnistyles(builtinSidebarNavIcon("search"), (theme) => ({
  color: theme.colors.foregroundMuted,
}));
const ThemedNewWorkspaceIcon = withUnistyles(builtinSidebarNavIcon("new-workspace"), (theme) => ({
  color: theme.colors.foregroundMuted,
}));

function SchedulesPanel() {
  return (
    <View style={styles.container} testID="schedules-panel">
      <SchedulesScreenContent />
    </View>
  );
}

// The pane stores the Settings view it shows; views are plain JSON.
const settingsPaneStateSchema = z.object({
  view: z.custom<SettingsView>(
    (value) => typeof value === "object" && value !== null && "kind" in value,
  ),
});
type SettingsPaneState = z.infer<typeof settingsPaneStateSchema>;

/** Settings with its own navigation: section links change this pane, not the app route. */
function SettingsPaneContent({ initialView }: { initialView: SettingsView }) {
  const isCompact = useIsCompactFormFactor();
  // Wide Settings has no root page of its own; the route redirects it to General.
  const fallbackView = useMemo<SettingsView>(
    () =>
      initialView.kind === "root" && !isCompact
        ? { kind: "section", section: "general" }
        : initialView,
    [initialView, isCompact],
  );
  const defaultState = useMemo<SettingsPaneState>(() => ({ view: fallbackView }), [fallbackView]);
  const [state, setState] = usePanelState(settingsPaneStateSchema, defaultState);
  const view =
    state.view.kind === "root" && !isCompact ? fallbackView : (state.view as SettingsView);
  const navigator = useMemo(
    () => ({ open: (next: SettingsView) => setState({ view: next }) }),
    [setState],
  );
  return (
    <View style={styles.container} testID="settings-panel">
      <HostRouteBootstrapBoundary>
        <SettingsPaneNavigatorProvider navigator={navigator}>
          <SettingsScreen view={view} onContentLayout={noop} />
        </SettingsPaneNavigatorProvider>
      </HostRouteBootstrapBoundary>
    </View>
  );
}

const SETTINGS_ROOT: SettingsView = { kind: "root" };

function SettingsPanel() {
  return <SettingsPaneContent initialView={SETTINGS_ROOT} />;
}

const hostsPaneStateSchema = z.object({ serverId: z.string().nullable() });
type HostsPaneState = z.infer<typeof hostsPaneStateSchema>;
const HOSTS_LIST_STATE: HostsPaneState = { serverId: null };

/** Just the hosts: the list, and a host's details in the same pane. */
function HostsPanel() {
  const [state, setState] = usePanelState(hostsPaneStateSchema, HOSTS_LIST_STATE);
  const handleAddHost = useAddHost();
  const enableBuiltInDaemonOption = useEnableBuiltInDaemonOption();
  const selectHost = useCallback((serverId: string) => setState({ serverId }), [setState]);
  const backToList = useCallback(() => setState(HOSTS_LIST_STATE), [setState]);
  return (
    <View style={styles.container} testID="hosts-panel">
      <HostRouteBootstrapBoundary>
        <ScrollView style={styles.container} contentContainerStyle={styles.hostsContent}>
          {state.serverId ? (
            <ClientHostDetailPage
              serverId={state.serverId}
              onBack={backToList}
              onAddHost={handleAddHost}
              onHostRemoved={backToList}
            />
          ) : (
            <ClientHostsSection
              onSelectHost={selectHost}
              onAddHost={handleAddHost}
              enableBuiltInDaemonOption={enableBuiltInDaemonOption}
            />
          )}
        </ScrollView>
      </HostRouteBootstrapBoundary>
    </View>
  );
}

export const settingsPanelRegistration = definePanel("settings", {
  component: SettingsPanel,
  presentation: settingsPresentation,
});

export const hostsPanelRegistration = definePanel("hosts", {
  component: HostsPanel,
  presentation: hostsPresentation,
});

export const workspacesPanelRegistration = definePanel("workspaces", {
  component: WorkspacesPanel,
  presentation: workspacesPresentation,
});

export const schedulesPanelRegistration = definePanel("schedules", {
  component: SchedulesPanel,
  presentation: schedulesPresentation,
});

const styles = StyleSheet.create((theme) => ({
  container: {
    flex: 1,
    minHeight: 0,
  },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
  },
  toolbarSpacer: {
    flex: 1,
  },
  hostsContent: {
    padding: theme.spacing[4],
  },
}));
