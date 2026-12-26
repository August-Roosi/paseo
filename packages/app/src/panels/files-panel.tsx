import { Text, View } from "react-native";
import Files from "lucide-react-native/icons/files";
import ArrowUp from "lucide-react-native/icons/arrow-up";
import Home from "lucide-react-native/icons/house";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import invariant from "tiny-invariant";
import { z } from "zod";
import { FileExplorerPane } from "@/components/file-explorer-pane";
import { PaneContentToolbar, ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { SearchField } from "@/components/ui/search-field";
import { usePaneContext, usePaneTarget } from "@/panels/pane-context";
import { definePanel, type PanelPresentation } from "@/panels/panel-registry";
import { useAddFileToChat } from "@/panels/use-add-file-to-chat";
import { usePanelState } from "@/panels/use-panel-state";
import { useHostRuntimeClient } from "@/runtime/host-runtime";
import { useWorkspaceDirectory } from "@/stores/session-store-hooks";
import { isAbsolutePath } from "@/utils/path";
import { workspaceRef } from "@/workspace/ref";

const ThemedFiles = withUnistyles(Files);
const ThemedArrowUp = withUnistyles(ArrowUp, (theme) => ({ color: theme.colors.foregroundMuted }));
const ThemedHome = withUnistyles(Home, (theme) => ({ color: theme.colors.foregroundMuted }));
const filesPanelPresentation = {
  label: (t) => t("panels.files.label"),
  subtitle: (t) => t("panels.files.subtitle"),
  tooltip: (t) => t("panels.files.tooltip"),
  icon: ThemedFiles,
} satisfies PanelPresentation;

/**
 * pisuhand: per-tab browse root. `null` follows the workspace directory; any other value is an
 * absolute folder on the host, so the pane can wander anywhere in the host's file tree.
 */
const filesPanelStateSchema = z.object({ root: z.string().nullable() });
type FilesPanelState = z.infer<typeof filesPanelStateSchema>;
const DEFAULT_STATE: FilesPanelState = { root: null };

function trimTrailingSlash(value: string): string {
  if (value === "/" || /^[A-Za-z]:\/$/.test(value)) return value;
  return value.replace(/\/+$/, "");
}

/** Parent of an absolute folder, or null at the filesystem root. */
export function parentFolder(folder: string): string | null {
  const normalized = trimTrailingSlash(folder.replace(/\\/g, "/"));
  if (normalized === "/" || /^[A-Za-z]:\/?$/.test(normalized)) return null;
  const index = normalized.lastIndexOf("/");
  if (index < 0) return null;
  if (index === 0) return "/";
  const parent = normalized.slice(0, index);
  return /^[A-Za-z]:$/.test(parent) ? `${parent}/` : parent;
}

/** An absolute path for a path the explorer reports relative to `root`. */
export function joinFolder(root: string, relativePath: string): string {
  const rel = relativePath.replace(/\\/g, "/").replace(/^\.\/?/, "");
  if (!rel) return root;
  return root.endsWith("/") ? `${root}${rel}` : `${root}/${rel}`;
}

function FilesPanel() {
  const { t } = useTranslation();
  const { workspace, commands } = usePaneContext();
  const { openPreferredTarget, openTargetToSide } = commands;
  const target = usePaneTarget();
  const { serverId, workspaceId } = workspace;
  invariant(target.kind === "files", "FilesPanel requires files target");
  const workspaceRoot = useWorkspaceDirectory(serverId, workspaceId);
  const client = useHostRuntimeClient(serverId);
  const [state, setState] = usePanelState(filesPanelStateSchema, DEFAULT_STATE);
  const { addFile, canAddToChat } = useAddFileToChat(workspace);

  const browseRoot = state.root ?? workspaceRoot ?? null;
  const isWorkspaceScope = state.root === null || state.root === workspaceRoot;
  // Explorer state is keyed by workspace ref; a folder outside the workspace gets its own key.
  const explorerWorkspace = useMemo(
    () =>
      isWorkspaceScope || !browseRoot
        ? workspace
        : workspaceRef(serverId, `pisuhand-folder:${browseRoot}`),
    [browseRoot, isWorkspaceScope, serverId, workspace],
  );

  const [pathDraft, setPathDraft] = useState(browseRoot ?? "");
  const [pathError, setPathError] = useState<string | null>(null);
  useEffect(() => {
    setPathDraft(browseRoot ?? "");
    setPathError(null);
  }, [browseRoot]);

  const setRoot = useCallback(
    (root: string | null) =>
      setState({ root: root !== null && root === workspaceRoot ? null : root }),
    [setState, workspaceRoot],
  );

  const goToPath = useCallback(async () => {
    const typed = pathDraft.trim();
    if (!typed || !client) return;
    // Relative input is taken from the current folder; `~` is expanded by the daemon.
    const base = browseRoot ?? "/";
    const isHome = typed === "~" || typed.startsWith("~/");
    const cwd = isAbsolutePath(typed) || isHome ? typed : base;
    const path = isAbsolutePath(typed) || isHome ? "." : typed;
    try {
      const listed = await client.listDirectory(cwd, path);
      const resolved =
        listed.absolutePath ??
        (isAbsolutePath(typed) ? trimTrailingSlash(typed) : joinFolder(base, listed.path));
      setRoot(resolved);
    } catch (error) {
      setPathError(
        t("panels.files.notADirectory", {
          path: typed,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  }, [browseRoot, client, pathDraft, setRoot, t]);

  const submitPath = useCallback(() => void goToPath(), [goToPath]);

  const parent = browseRoot ? parentFolder(browseRoot) : null;
  const goUp = useCallback(() => {
    if (parent) setRoot(parent);
  }, [parent, setRoot]);
  const goToProject = useCallback(() => setRoot(null), [setRoot]);

  // Files outside the workspace open by absolute path; file tabs already support that.
  const toTargetPath = useCallback(
    (path: string) => (isWorkspaceScope || !browseRoot ? path : joinFolder(browseRoot, path)),
    [browseRoot, isWorkspaceScope],
  );
  const onOpenFile = useCallback(
    (path: string) =>
      openPreferredTarget({ kind: "file", path: toTargetPath(path) }, "explorerFiles"),
    [openPreferredTarget, toTargetPath],
  );
  const onOpenFileToSide = useCallback(
    (path: string) => openTargetToSide?.({ kind: "file", path: toTargetPath(path) }),
    [openTargetToSide, toTargetPath],
  );
  const onAddToChat = useCallback(
    (path: string) => addFile(toTargetPath(path)),
    [addFile, toTargetPath],
  );

  const toolbar = useMemo(
    () => (
      <PaneContentToolbar style={styles.toolbar} testID="files-path-bar">
        <ToolbarButton
          label={t("panels.files.up")}
          onPress={goUp}
          disabled={!parent}
          testID="files-path-up"
        >
          <ThemedArrowUp size={14} />
        </ToolbarButton>
        <ToolbarButton
          label={t("panels.files.projectRoot")}
          onPress={goToProject}
          disabled={!workspaceRoot || isWorkspaceScope}
          testID="files-path-project"
        >
          <ThemedHome size={14} />
        </ToolbarButton>
        {/* The field keeps its own text buffer, so remount it when the folder changes. */}
        <View style={styles.pathField} key={browseRoot ?? ""}>
          <SearchField
            size="sm"
            fullWidth
            value={pathDraft}
            onChangeText={setPathDraft}
            onSubmitEditing={submitPath}
            placeholder={t("panels.files.pathPlaceholder")}
            clearAccessibilityLabel={t("panels.files.pathClear")}
            testID="files-path-input"
          />
        </View>
      </PaneContentToolbar>
    ),
    [
      browseRoot,
      goToProject,
      goUp,
      isWorkspaceScope,
      parent,
      pathDraft,
      submitPath,
      t,
      workspaceRoot,
    ],
  );

  if (!browseRoot) {
    return (
      <View style={styles.centerState}>
        <Text>{t("panels.file.directoryMissing")}</Text>
      </View>
    );
  }
  return (
    <View style={styles.container}>
      {toolbar}
      {pathError ? (
        <Text style={styles.error} testID="files-path-error">
          {pathError}
        </Text>
      ) : null}
      <View style={styles.container}>
        <FileExplorerPane
          // Each browse root gets its own tree state; outside the workspace the tree is keyed by
          // path, since workspace-keyed state belongs to the workspace directory.
          key={browseRoot}
          workspace={explorerWorkspace}
          workspaceRoot={browseRoot}
          onOpenFile={onOpenFile}
          onOpenFileToSide={openTargetToSide ? onOpenFileToSide : undefined}
          onAddToChat={canAddToChat ? onAddToChat : undefined}
        />
      </View>
    </View>
  );
}

export const filesPanelRegistration = definePanel("files", {
  component: FilesPanel,
  presentation: filesPanelPresentation,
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
  pathField: {
    flex: 1,
    minWidth: 0,
  },
  error: {
    color: theme.colors.destructive,
    fontSize: theme.fontSize.sm,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[1],
  },
  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: theme.spacing[4],
  },
}));
