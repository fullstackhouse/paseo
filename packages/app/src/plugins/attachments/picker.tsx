import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type RefObject,
} from "react";
import { View } from "react-native";
import { withUnistyles } from "react-native-unistyles";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { PluginAttachmentItem, PluginSerializableIcon } from "@getpaseo/plugin";
import type { PluginHostProps } from "@getpaseo/plugin/client";
import type {
  PluginAttachmentActionContribution,
  PluginAttachmentSourceContribution,
} from "../types";
import { searchPluginAttachments } from "@getpaseo/plugin/client/host";
import type { UserComposerAttachment } from "@/attachments/types";
import type { AttachmentMenuItem } from "@/composer/input/input";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox";
import { useFetchQuery } from "@/data/query";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { PluginIconView } from "../icons";
import { pluginThemeMapping, usePluginItemHost } from "../item-host";
import { PluginEnvironmentProvider } from "../popover";
import { SurfaceErrorBoundary } from "../surface-error-boundary";
import { useInstalledPlugins } from "../registry";
import type { InstalledPlugin } from "../types";
import { createPluginResourceAttachment, togglePluginResourceAttachment } from "./model";

const SEARCH_STALE_TIME_MS = 30_000;
const EMPTY_ATTACHMENT_ITEMS: PluginAttachmentItem[] = [];
const iconColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

function SourceIcon({ icon, color = "" }: { icon: PluginSerializableIcon; color?: string }) {
  return <PluginIconView icon={icon} size={ICON_SIZE.md} color={color} />;
}

const ThemedSourceIcon = withUnistyles(SourceIcon);

interface InstalledAttachmentSource {
  plugin: InstalledPlugin;
  source: PluginAttachmentSourceContribution;
  key: string;
}

interface InstalledAttachmentAction {
  plugin: InstalledPlugin;
  action: PluginAttachmentActionContribution;
  key: string;
}

interface PluginAttachmentPickerInput {
  serverId: string;
  client: DaemonClient | null;
  connected: boolean;
  attachments: UserComposerAttachment[];
  onChangeAttachments: (attachments: UserComposerAttachment[]) => void;
  anchorRef: RefObject<View | null>;
  /** Where an attachment action's text goes: the composer's cursor. */
  insertText: (text: string) => void;
  /** The running agent behind this composer; undefined in a draft or New workspace composer. */
  agentId: string | undefined;
}

interface PluginAttachmentPickerBinding {
  menuItems: AttachmentMenuItem[];
  picker: ReactElement | null;
}

function searchEmptyText(error: unknown, isFetching: boolean): string {
  if (error instanceof Error) return error.message;
  if (error) return String(error);
  return isFetching ? "Searching..." : "No results";
}

function installedAttachmentSources(
  plugins: InstalledPlugin[],
  serverId: string,
): InstalledAttachmentSource[] {
  return plugins
    .filter((plugin) => plugin.serverId === serverId)
    .flatMap((plugin) =>
      plugin.attachmentSources.map((source) => ({
        plugin,
        source,
        key: `${plugin.id}/${source.id}`,
      })),
    );
}

function installedAttachmentActions(
  plugins: InstalledPlugin[],
  serverId: string,
): InstalledAttachmentAction[] {
  return plugins
    .filter((plugin) => plugin.serverId === serverId)
    .flatMap((plugin) =>
      plugin.attachmentActions.map((action) => ({
        plugin,
        action,
        key: `${plugin.id}/${action.id}`,
      })),
    );
}

/** A crashed action closes, so picking its menu entry again mounts it fresh. */
function CloseOnError({ close }: { close: () => void }) {
  useEffect(close, [close]);
  return null;
}

/** Mounts an attachment action's own UI, behind the plugin's environment and error boundary. */
function AttachmentActionHost({
  entry,
  agentId,
  insertText,
  close,
  theme,
}: {
  entry: InstalledAttachmentAction;
  agentId: string | undefined;
  insertText: (text: string) => void;
  close: () => void;
  theme: PluginHostProps["theme"];
}) {
  const { environment, props } = usePluginItemHost(entry.plugin, theme);
  const { Component } = entry.action;
  const renderError = useCallback(() => <CloseOnError close={close} />, [close]);
  return (
    <PluginEnvironmentProvider environment={environment}>
      <SurfaceErrorBoundary
        installation={entry.plugin}
        Surface={Component}
        renderError={renderError}
      >
        <Component {...props} agentId={agentId} insertText={insertText} close={close} />
      </SurfaceErrorBoundary>
    </PluginEnvironmentProvider>
  );
}

const ThemedAttachmentActionHost = withUnistyles(AttachmentActionHost);

function attachmentOptions(items: PluginAttachmentItem[]): ComboboxOption[] {
  return items.map((item) => ({
    id: item.id,
    label: `${item.identifier} ${item.title}`,
    description: item.subtitle,
  }));
}

export function usePluginAttachmentPicker(
  input: PluginAttachmentPickerInput,
): PluginAttachmentPickerBinding {
  const plugins = useInstalledPlugins();
  const sources = useMemo(
    () => installedAttachmentSources(plugins, input.serverId),
    [input.serverId, plugins],
  );
  const actions = useMemo(
    () => installedAttachmentActions(plugins, input.serverId),
    [input.serverId, plugins],
  );
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [activeActionKey, setActiveActionKey] = useState<string | null>(null);
  const activeAction = actions.find((candidate) => candidate.key === activeActionKey) ?? null;
  const closeAction = useCallback(() => setActiveActionKey(null), []);
  const [query, setQuery] = useState("");
  const active = sources.find((candidate) => candidate.key === activeKey) ?? null;
  const trimmedQuery = query.trim();
  const search = useFetchQuery(
    {
      queryKey: [
        "plugin-attachment-search",
        input.serverId,
        active?.plugin.id ?? "",
        active?.source.id ?? "",
        trimmedQuery,
      ],
      queryFn: async () => {
        if (!input.client || !active) throw new Error("Plugin host is offline");
        const client = input.client;
        return searchPluginAttachments(
          active.source,
          (method, rpcInput) => client.invokePluginRpc(active.plugin.id, method, rpcInput),
          trimmedQuery,
        );
      },
      enabled: input.connected && active !== null,
      dataShape: "list",
      staleTimeMs: SEARCH_STALE_TIME_MS,
    },
    active?.plugin.queryClient,
  );
  const items = search.error
    ? EMPTY_ATTACHMENT_ITEMS
    : (search.data?.items ?? EMPTY_ATTACHMENT_ITEMS);
  const options = useMemo(() => attachmentOptions(items), [items]);
  const close = useCallback(() => {
    setActiveKey(null);
    setQuery("");
  }, []);
  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (!open) close();
    },
    [close],
  );
  const handleSelect = useCallback(
    (itemId: string) => {
      if (!active) return;
      const item = items.find((candidate) => candidate.id === itemId);
      if (!item) return;
      const attachment = createPluginResourceAttachment(
        {
          pluginId: active.plugin.id,
          sourceId: active.source.id,
          sourceTitle: active.plugin.i18n.resolve(active.source.title, active.plugin.locale),
          sourceIcon: active.source.icon,
        },
        item,
      );
      input.onChangeAttachments(togglePluginResourceAttachment(input.attachments, attachment));
      close();
    },
    [active, close, input, items],
  );
  const menuItems = useMemo(
    () => [
      ...sources.map(({ key, source, plugin }) => ({
        id: `plugin:${key}`,
        label: `Attach ${plugin.i18n.resolve(source.title, plugin.locale)}`,
        icon: <ThemedSourceIcon icon={source.icon} uniProps={iconColorMapping} />,
        onSelect: () => setActiveKey(key),
      })),
      ...actions.map(({ key, action, plugin }) => ({
        id: `plugin-action:${key}`,
        label: plugin.i18n.resolve(action.title, plugin.locale),
        icon: <ThemedSourceIcon icon={action.icon} uniProps={iconColorMapping} />,
        onSelect: () => setActiveActionKey(key),
      })),
    ],
    [actions, sources],
  );
  if (activeAction) {
    return {
      menuItems,
      picker: (
        <ThemedAttachmentActionHost
          key={activeAction.key}
          entry={activeAction}
          agentId={input.agentId}
          insertText={input.insertText}
          close={closeAction}
          uniProps={pluginThemeMapping}
        />
      ),
    };
  }
  if (!active) return { menuItems, picker: null };
  return {
    menuItems,
    picker: (
      <Combobox
        options={options}
        value=""
        onSelect={handleSelect}
        searchable
        searchPlaceholder={active.plugin.i18n.resolve(
          active.source.searchPlaceholder,
          active.plugin.locale,
        )}
        title={active.plugin.i18n.resolve(active.source.pickerTitle, active.plugin.locale)}
        open
        onOpenChange={handleOpenChange}
        onSearchQueryChange={setQuery}
        desktopPlacement="top-start"
        anchorRef={input.anchorRef}
        emptyText={searchEmptyText(search.error, search.isFetching)}
      />
    ),
  };
}
