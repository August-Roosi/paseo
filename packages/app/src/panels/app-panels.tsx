import { useCallback, useMemo } from "react";
import { View } from "react-native";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import Server from "lucide-react-native/icons/server";
import Settings from "lucide-react-native/icons/settings";
import { z } from "zod";
import FolderTree from "lucide-react-native/icons/folder-tree";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { SidebarWorkspaceBody } from "@/components/left-sidebar";
import { SidebarListTopScrimProvider } from "@/components/sidebar/sidebar-list-scroll";
import { SidebarModelProvider } from "@/components/sidebar/sidebar-model";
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
import { builtinSidebarNavLabelKey } from "@/sidebar-nav";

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

/** The left sidebar's project and workspace list, as a pane. */
function WorkspacesPanel() {
  const openProjectPicker = useOpenAddProject();
  const { open: openImportSession, sheet: importSessionSheet } = useImportSession();
  const handleAddProject = useCallback(() => {
    void openProjectPicker();
  }, [openProjectPicker]);
  return (
    <View style={styles.container} testID="workspaces-panel">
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
      {importSessionSheet}
    </View>
  );
}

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
          <SettingsScreen view={view} />
        </SettingsPaneNavigatorProvider>
      </HostRouteBootstrapBoundary>
    </View>
  );
}

const SETTINGS_ROOT: SettingsView = { kind: "root" };
const SETTINGS_HOSTS: SettingsView = { kind: "section", section: "hosts" };

function SettingsPanel() {
  return <SettingsPaneContent initialView={SETTINGS_ROOT} />;
}

function HostsPanel() {
  return <SettingsPaneContent initialView={SETTINGS_HOSTS} />;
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

const styles = StyleSheet.create(() => ({
  container: {
    flex: 1,
    minHeight: 0,
  },
}));
