# pisuhand round 2: everything is a pane, pinned panes

Fork-only design (branch `pisuhand`). Goal from the owner: every piece of the UI is a pane that can
be opened, closed, split and dragged; nothing has to be visible. Pinned panes stay put while you
switch workspaces.

## Where things stand (upstream + round 1)

- Each workspace has its own split layout (`workspace-layout-store`, keyed `serverId:workspaceId`).
  Tabs live in panes; `panel-manifest.ts` says which kinds may go where.
- Round 1 made Files (multi-instance, free navigation), Changes and Usage ordinary panes.
- App-wide UI lives outside any layout: the left sidebar (`components/left-sidebar.tsx`, mounted in
  `app/_layout.tsx`), Settings (`/settings/...` routes, `screens/settings-screen.tsx`), Schedules
  (`/schedules`, `screens/schedules-screen.tsx`), hosts (sidebar host picker + settings).

## Design

### 1. App-scoped pane kinds

New tab kinds that do not depend on a workspace:

| kind         | content                                   | instances |
| ------------ | ----------------------------------------- | --------- |
| `workspaces` | the sidebar's project/workspace list      | one       |
| `hosts`      | connected hosts and status                | one       |
| `settings`   | Settings, with its own in-pane navigation | one       |
| `schedules`  | Schedules and their logs                  | one       |
| `usage`      | (round 1)                                 | one       |

They can open in any pane from the new-tab launcher, like every other kind.

Settings and Schedules navigate with `router.push` today (14 call sites). Inside a pane they get a
navigation context instead: the same screens, but "go to section X" updates the pane's own state
(`usePanelState`) rather than the app route. Outside a pane (the existing routes) nothing changes.

### 2. Pinning = app docks

A pinned pane must survive workspace switches, which per-workspace layouts cannot do. So pinned
panes live in **docks**: a left and a right region outside the workspace split tree, each holding
its own small split layout that is global (persisted once, not per workspace).

- Pin: tab menu "Pin" (or drag onto a dock) moves the tab into a dock. Unpin moves it back into the
  focused workspace pane.
- Workspace-bound kinds (agent, terminal, file, Files, Changes, ...) can be pinned too; a pinned
  one keeps the workspace it was opened in (Files/Changes for that workspace, shown wherever you
  are).
- An empty dock takes no space. Nothing is mandatory.
- The left sidebar becomes the default content of the left dock (a pinned `workspaces` pane), so
  out of the box the app looks the same, but it can be closed, moved or split like anything else.
  A command / keyboard shortcut reopens it.

### 3. Compact (phone) layouts

Phones keep upstream behaviour: docks render as the existing overlay sheets; app-scoped panes open
full-screen. (The store phone app keeps upstream UI anyway until we ship our own APK.)

## Steps (each its own commit, typecheck + tests per step)

1. App-scoped kinds `workspaces`, `hosts`, `schedules` as panes (no pinning yet).
2. `settings` pane with in-pane navigation.
3. Global dock store + rendering (left/right), pin/unpin from the tab menu. Done; dragging a tab onto a dock is still open.
4. Left sidebar → default pinned `workspaces` pane; reopen command; remove the fixed sidebar. Done (wide layouts): the sidebar toggle, its shortcut and the command center show and hide the pane; see `docks/sidebar-dock-sync.ts`.
5. Pinning workspace-bound panes. Done: Files and Changes follow the open workspace by default and can be fixed to one (link button in the dock tab); other workspace-bound panes keep their workspace and say which one.

## Upstream cost

Changes stay inside the app package and keep upstream's per-workspace layout model, so rebasing
onto upstream should mostly touch the manifest, identity, launcher and `_layout.tsx`.
