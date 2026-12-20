import type { LinkProps } from "@getpaseo/plugin/client/ui";
import { classifyLink } from "@getpaseo/protocol/link-classification";
import { useRef, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import type { GestureResponderEvent } from "react-native";
import { LinkMenu, useOpenLinkMenu, type LinkMenuSubject } from "@/components/markdown/link-menu";
import { PressHighlight } from "@/components/ui/press-highlight";
import { isWeb } from "@/constants/platform";
import { useOptionalToast } from "@/contexts/toast-context";
import { useStableEvent } from "@/hooks/use-stable-event";
import { usePluginLinkResolver } from "@/plugins/link-handlers";
import { openExternalUrl } from "@/utils/open-external-url";
import { usePluginInstallationServerId } from "../installation-provider";

/** A plugin's link, with the menu Markdown links have. */
export function Link(props: LinkProps): ReactElement {
  const serverId = usePluginInstallationServerId();
  const pluginLinks = usePluginLinkResolver(serverId);
  const describeLink = useStableEvent(({ url }: { url: string }): LinkMenuSubject | null => {
    const classified = classifyLink(url);
    if (classified.kind === "block") return null;
    const plugin = classified.kind === "web" ? pluginLinks.resolve(classified.url) : null;
    return {
      kind: "link",
      linkKind: classified.kind,
      url: classified.url,
      workspace: null,
      plugin,
    };
  });
  const openUrl = useOpenUrl(pluginLinks.resolve);
  const press = useStableEvent(() => (props.onPress ? props.onPress() : openUrl(props.url)));
  return (
    <LinkMenu describeLink={describeLink}>
      <LinkTarget {...props} onPress={press} />
    </LinkMenu>
  );
}

function useOpenUrl(resolve: ReturnType<typeof usePluginLinkResolver>["resolve"]) {
  const { t } = useTranslation();
  const toast = useOptionalToast();
  return useStableEvent((url: string) => {
    const classified = classifyLink(url);
    if (classified.kind === "block") return;
    // A link a plugin opens goes to that plugin, as in Markdown.
    const plugin = classified.kind === "web" ? resolve(classified.url) : null;
    if (plugin) {
      plugin.open();
      return;
    }
    void openExternalUrl(classified.url).catch((error) => {
      console.warn("[plugin Link] Failed to open external URL", error);
      toast?.error(t("workspace.linkActions.openFailed"));
    });
  });
}

function LinkTarget({
  url,
  onPress,
  children,
  style,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: LinkProps & { onPress(): void }): ReactElement {
  const openMenu = useOpenLinkMenu();
  // A long press reports no position; the touch that started it does.
  const touch = useRef({ x: 0, y: 0 });
  const handlePressIn = useStableEvent((event: GestureResponderEvent) => {
    touch.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY };
  });
  const handleLongPress = useStableEvent(() => {
    openMenu?.({ url }, touch.current);
  });
  const handleContextMenu = useStableEvent((event: MouseEvent) => {
    if (!openMenu?.({ url }, { x: event.pageX, y: event.pageY })) return;
    event.preventDefault();
    event.stopPropagation();
  });
  // The plugin draws the link, so there is no pressed fill.
  return (
    <PressHighlight
      accessibilityRole="link"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      testID={testID}
      style={style}
      onPress={onPress}
      onPressIn={isWeb ? undefined : handlePressIn}
      // Web opens the menu from `contextmenu`, which a touch long press also fires. An onLongPress
      // there lets the click that ends the press land on the menu's backdrop and close it, as
      // `ContextMenuTrigger` notes.
      onLongPress={isWeb ? undefined : handleLongPress}
      {...{ onContextMenu: handleContextMenu }}
    >
      {children}
    </PressHighlight>
  );
}
