import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useRouter, type Href } from "expo-router";
import type { SettingsView } from "@/navigation/settings-navigation";
import { isHostSectionSlug, isSettingsSectionSlug } from "@/utils/host-routes";

/**
 * pisuhand: lets Settings run inside a workspace pane. Settings navigates by pushing `/settings/...`
 * routes; inside a pane those routes become the pane's own view instead of leaving the workspace.
 * Outside a pane (the normal Settings routes) nothing changes.
 */

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function hrefPathname(href: Href): string | null {
  if (typeof href === "string") return href.split(/[?#]/)[0] ?? null;
  return typeof href.pathname === "string" ? href.pathname : null;
}

function parseHostRoute(serverId: string, rest: string[]): SettingsView | null {
  const [first, second, third] = rest;
  if (first === undefined) return { kind: "host", serverId, section: "daemon" };
  if (first === "projects" && second !== undefined) {
    return { kind: "project", serverId, projectId: second };
  }
  if (first === "providers" && second !== undefined) {
    return { kind: "provider", serverId, providerId: second };
  }
  if (first === "plugins" && second !== undefined) {
    return third === undefined
      ? { kind: "plugin", serverId, pluginId: second }
      : { kind: "plugin", serverId, pluginId: second, screenId: third };
  }
  if (first === "plugin-directory" && second !== undefined && third !== undefined) {
    return { kind: "pluginListing", serverId, listingId: `${second}/${third}` };
  }
  if (rest.length === 1 && isHostSectionSlug(first)) {
    return { kind: "host", serverId, section: first };
  }
  return null;
}

/** The Settings view a `/settings/...` route shows, or null for any other route. */
export function parseSettingsHref(href: Href): SettingsView | null {
  const pathname = hrefPathname(href);
  if (!pathname) return null;
  const segments = pathname.split("/").filter(Boolean).map(decodeSegment);
  if (segments[0] !== "settings") return null;
  const [, area, serverId, ...rest] = segments;
  if (area === undefined) return { kind: "root" };
  if (area === "device-hosts" && serverId !== undefined && rest.length === 0) {
    return { kind: "clientHost", serverId };
  }
  if (area === "hosts" && serverId !== undefined) return parseHostRoute(serverId, rest);
  if (serverId === undefined && isSettingsSectionSlug(area)) {
    return { kind: "section", section: area };
  }
  return null;
}

export interface SettingsPaneNavigator {
  open: (view: SettingsView) => void;
}

const SettingsPaneNavigatorContext = createContext<SettingsPaneNavigator | null>(null);

export function SettingsPaneNavigatorProvider({
  navigator,
  children,
}: {
  navigator: SettingsPaneNavigator;
  children: ReactNode;
}) {
  return (
    <SettingsPaneNavigatorContext.Provider value={navigator}>
      {children}
    </SettingsPaneNavigatorContext.Provider>
  );
}

/** Non-null while Settings renders inside a pane. */
export function useSettingsPaneNavigator(): SettingsPaneNavigator | null {
  return useContext(SettingsPaneNavigatorContext);
}

export interface SettingsRouter {
  push: (href: Href) => void;
  replace: (href: Href) => void;
  dismissTo: (href: Href) => void;
}

/**
 * The router Settings navigates with. Inside a pane, Settings routes open in the pane and any
 * other route goes to the app router as usual.
 */
export function useSettingsRouter(): SettingsRouter {
  const router = useRouter();
  const paneNavigator = useSettingsPaneNavigator();
  return useMemo(() => {
    if (!paneNavigator) {
      return {
        push: (href) => router.push(href),
        replace: (href) => router.replace(href),
        dismissTo: (href) => router.dismissTo(href),
      };
    }
    const route =
      (fallback: (href: Href) => void) =>
      (href: Href): void => {
        const view = parseSettingsHref(href);
        if (view) paneNavigator.open(view);
        else fallback(href);
      };
    return {
      push: route((href) => router.push(href)),
      replace: route((href) => router.replace(href)),
      dismissTo: route((href) => router.dismissTo(href)),
    };
  }, [paneNavigator, router]);
}
