import { useMemo } from "react";
import { ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";
import CircleGauge from "lucide-react-native/icons/circle-gauge";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { getHostPickerLabel } from "@/components/hosts/host-picker";
import { PaneContentToolbar } from "@/components/ui/pane-content-toolbar";
import { definePanel, type PanelPresentation } from "@/panels/panel-registry";
import { builtinSidebarNavLabelKey } from "@/sidebar-nav";
import { useHostUsageWithControls } from "@/usage/controls";
import { hasHostChoice, useUsageHostSelection } from "@/usage/hosts";
import type { UsageHost } from "@/usage/model";
import { UsageBody, UsageMessage } from "@/usage/usage-section";

/**
 * pisuhand: Usage as an ordinary workspace pane, so it can sit in a split beside agents instead
 * of only in the pop-up. Same host selection, controls and cards as the pop-up.
 */
const ThemedCircleGauge = withUnistyles(CircleGauge);
const usagePanelPresentation = {
  label: (t) => t(builtinSidebarNavLabelKey("usage")),
  subtitle: (t) => t(builtinSidebarNavLabelKey("usage")),
  tooltip: (t) => t(builtinSidebarNavLabelKey("usage")),
  icon: ThemedCircleGauge,
} satisfies PanelPresentation;

function UsagePanel() {
  const { t } = useTranslation();
  const { serverId, connectedHosts, select } = useUsageHostSelection();
  if (!serverId) {
    return (
      <View style={styles.body}>
        <UsageMessage text={t("providerUsage.noHosts")} />
      </View>
    );
  }
  return <HostUsagePanel serverId={serverId} hosts={connectedHosts} onSelectHost={select} />;
}

function HostUsagePanel({
  serverId,
  hosts,
  onSelectHost,
}: {
  serverId: string;
  hosts: UsageHost[];
  onSelectHost: (serverId: string) => void;
}) {
  const hostSelection = useMemo(
    () => ({ hosts, serverId, onSelect: onSelectHost }),
    [hosts, onSelectHost, serverId],
  );
  const { view, display, refresh, controls, openOptions } = useHostUsageWithControls(hostSelection);
  const hostLabel = hasHostChoice(hostSelection)
    ? getHostPickerLabel(hostSelection.hosts, hostSelection.serverId)
    : null;
  return (
    <View style={styles.container} testID="usage-panel">
      <PaneContentToolbar style={styles.toolbar}>
        <View style={styles.hostLabel}>{hostLabel ? <UsageMessage text={hostLabel} /> : null}</View>
        {controls}
      </PaneContentToolbar>
      <ScrollView style={styles.container} contentContainerStyle={styles.body}>
        <View key={serverId} testID={`usage-host-${serverId}`}>
          <UsageBody
            serverId={serverId}
            view={view}
            display={display}
            onRefresh={refresh}
            onOpenSources={openOptions}
          />
        </View>
      </ScrollView>
    </View>
  );
}

export const usagePanelRegistration = definePanel("usage", {
  component: UsagePanel,
  presentation: usagePanelPresentation,
});

const styles = StyleSheet.create((theme) => ({
  container: {
    flex: 1,
    minHeight: 0,
  },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[3],
  },
  hostLabel: {
    flex: 1,
    minWidth: 0,
  },
  body: {
    padding: theme.spacing[4],
  },
}));
