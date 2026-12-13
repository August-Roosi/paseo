import { useCallback } from "react";
import { View } from "react-native";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import FolderTree from "lucide-react-native/icons/folder-tree";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { SidebarWorkspaceBody } from "@/components/left-sidebar";
import { SidebarListTopScrimProvider } from "@/components/sidebar/sidebar-list-scroll";
import { SidebarModelProvider } from "@/components/sidebar/sidebar-model";
import { useImportSession } from "@/hooks/use-import-session";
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
