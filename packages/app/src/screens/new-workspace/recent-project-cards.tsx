import { useCallback, useMemo, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Pin from "lucide-react-native/icons/pin";
import PinOff from "lucide-react-native/icons/pin-off";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import {
  buildAgentProfileTags,
  useAgentProfiles,
  type AgentProfile,
  type MaterializedAgentProfile,
} from "@/agent-profiles";
import { SettingsSection } from "@/components/settings/headings/settings-section";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import type { MenuTriggerState } from "@/components/ui/menu";
import { useProvidersSnapshot } from "@/hooks/use-providers-snapshot";
import { usePinnedProjectsStore } from "@/projects/pins/store";
import type { Theme } from "@/styles/theme";
import { formatCompactTimeAgo } from "@/utils/time";
import { ProjectIcon } from "./form/icons";
import { resolveProjectCard, type ProjectCardSetup } from "./project-card-setup";
import type { RecentProjectChoice } from "./project-picker";
import { SortableCards } from "./sortable-cards";

function choiceKey(choice: RecentProjectChoice): string {
  return choice.optionId;
}

/** `setup` is what the card shows and the composer should take on; null leaves the composer alone. */
type SelectRecentProject = (
  choice: RecentProjectChoice,
  setup: MaterializedAgentProfile | null,
) => void;

/**
 * "Recent projects": the host's latest projects as cards. Each names the setup its last agent ran
 * with, or the agent profile that setup came from, and choosing one picks the project and applies it.
 * `grid` sits under the composer on wide layouts; `scroll` is a single swipeable row above the
 * compact fields. Cards keep their order when you pick, so one never moves under the pointer.
 * Right click (long press on touch) pins or unpins the card's project, for sidebars grouped by
 * status that show no project rows. Pinned cards also drag into a new order on web and desktop.
 */
export function RecentProjectCards({
  kind = "recent",
  layout,
  serverId,
  choices,
  iconDataByProjectViewKey,
  selectedOptionId,
  disabled,
  onSelect,
  style,
}: {
  /** "pinned" is the same cards under their own heading, for the projects pinned on this device. */
  kind?: "recent" | "pinned";
  layout: "grid" | "scroll";
  serverId: string;
  choices: RecentProjectChoice[];
  iconDataByProjectViewKey: Map<string, string | null>;
  selectedOptionId: string;
  disabled: boolean;
  onSelect: SelectRecentProject;
  style?: StyleProp<ViewStyle>;
}): ReactElement | null {
  const { t } = useTranslation();
  const { entries } = useProvidersSnapshot(choices.length > 0 ? serverId : null, { cwd: null });
  const { profiles } = useAgentProfiles(serverId);
  const reorderPins = usePinnedProjectsStore((state) => state.reorderPins);
  const handleReorder = useCallback(
    (next: RecentProjectChoice[]) => reorderPins(next.map((choice) => choice.project.viewKey)),
    [reorderPins],
  );
  const renderCard = useCallback(
    (choice: RecentProjectChoice) => (
      <RecentProjectCard
        choice={choice}
        entries={entries}
        profiles={profiles}
        iconDataUri={iconDataByProjectViewKey.get(choice.project.viewKey) ?? null}
        selected={choice.optionId === selectedOptionId}
        disabled={disabled}
        onSelect={onSelect}
        testID={`new-workspace-${kind}-project-${choice.project.viewKey}`}
      />
    ),
    [disabled, entries, iconDataByProjectViewKey, kind, onSelect, profiles, selectedOptionId],
  );
  if (choices.length === 0) return null;
  const cellStyle = layout === "grid" ? styles.gridCell : styles.scrollCell;
  const cards =
    kind === "pinned" ? (
      <SortableCards
        data={choices}
        keyExtractor={choiceKey}
        renderCard={renderCard}
        layout={layout}
        cellStyle={cellStyle}
        disabled={disabled || choices.length < 2}
        onReorder={handleReorder}
      />
    ) : (
      choices.map((choice) => (
        <View key={choiceKey(choice)} style={cellStyle}>
          {renderCard(choice)}
        </View>
      ))
    );
  return (
    <SettingsSection
      title={
        kind === "pinned" ? t("newWorkspace.pinnedProjects") : t("newWorkspace.recentProjects")
      }
      flush
      style={style}
      testID={`new-workspace-${kind}-projects`}
    >
      {layout === "grid" ? (
        <View style={styles.grid} accessibilityRole="radiogroup">
          {cards}
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.scroll}
          contentContainerStyle={styles.scrollRow}
          accessibilityRole="radiogroup"
        >
          {cards}
        </ScrollView>
      )}
    </SettingsSection>
  );
}

/**
 * "Opus 5.5 · Auto · High": the model names its provider, so the provider shows only without one,
 * or when another provider offers the same model ("Claude (cloud) · Opus 5.5 · Auto").
 */
export function summarizeAgentSetup(
  setup: Pick<MaterializedAgentProfile, "provider" | "modelId" | "modeId" | "thinkingOptionId">,
  entries: readonly ProviderSnapshotEntry[] | undefined,
): string {
  // Agents may record a model alias ("haiku"); the catalog labels the model it stands for.
  const model = entries
    ?.find((entry) => entry.provider === setup.provider)
    ?.models?.find(
      (candidate) => candidate.id === setup.modelId || candidate.aliases?.includes(setup.modelId),
    );
  const sharedModel =
    model !== undefined &&
    (entries ?? []).some(
      (entry) =>
        entry.provider !== setup.provider &&
        entry.models?.some((candidate) => candidate.id === model.id),
    );
  const tags = buildAgentProfileTags({
    profile: {
      id: "",
      name: "",
      provider: setup.provider,
      model: model?.id ?? setup.modelId,
      modeId: setup.modeId,
      thinkingOptionId: setup.thinkingOptionId,
    },
    entries,
    formatFeatureCount: () => "",
  });
  const hasModel = tags.some((tag) => tag.id === "model");
  return tags
    .filter((tag) => tag.id !== "features" && !(hasModel && !sharedModel && tag.id === "provider"))
    .map((tag) => tag.label)
    .join(" · ");
}

/** "opus" for a card that follows an agent profile, plus what that profile leaves open. */
export function summarizeProjectCard(
  { setup, profile }: ProjectCardSetup,
  entries: readonly ProviderSnapshotEntry[] | undefined,
): string {
  if (!profile) return summarizeAgentSetup(setup, entries);
  const open = buildAgentProfileTags({
    profile: {
      id: "",
      name: "",
      provider: setup.provider,
      model: profile.model?.trim() ? "" : setup.modelId,
      modeId: profile.modeId?.trim() ? "" : setup.modeId,
      thinkingOptionId: profile.thinkingOptionId?.trim() ? "" : setup.thinkingOptionId,
    },
    entries,
    formatFeatureCount: () => "",
  }).filter((tag) => tag.id !== "provider");
  return [profile.name, ...open.map((tag) => tag.label)].join(" · ");
}

function RecentProjectCard({
  choice,
  entries,
  profiles,
  iconDataUri,
  selected,
  disabled,
  onSelect,
  testID,
}: {
  choice: RecentProjectChoice;
  entries: readonly ProviderSnapshotEntry[] | undefined;
  profiles: readonly AgentProfile[] | null;
  iconDataUri: string | null;
  selected: boolean;
  disabled: boolean;
  onSelect: SelectRecentProject;
  testID: string;
}): ReactElement {
  const { project, agentSetup, lastUsedAt } = choice;
  const card = useMemo(
    () => (agentSetup ? resolveProjectCard(agentSetup, entries, profiles) : null),
    [agentSetup, entries, profiles],
  );
  const setup = card?.setup ?? null;
  const summary = card ? summarizeProjectCard(card, entries) : "";
  const timeAgo = lastUsedAt > 0 ? formatCompactTimeAgo(new Date(lastUsedAt)) : "";
  const handlePress = useCallback(() => onSelect(choice, setup), [choice, onSelect, setup]);
  const cardStyle = useCallback(
    ({ pressed, hovered, open }: MenuTriggerState) => [
      styles.card,
      !disabled && (hovered || open) && styles.cardHovered,
      selected && styles.cardSelected,
      !disabled && pressed && styles.cardPressed,
      disabled && styles.cardDisabled,
    ],
    [disabled, selected],
  );
  const accessibilityLabel = useMemo(
    () => [project.projectName, summary].filter(Boolean).join(", "),
    [project.projectName, summary],
  );
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <ContextMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <ContextMenuTrigger
        onPress={handlePress}
        disabled={disabled}
        style={cardStyle}
        highlightStyle={styles.cardHighlight}
        accessibilityRole="radio"
        accessibilityLabel={accessibilityLabel}
        aria-checked={selected}
        testID={testID}
      >
        <View style={styles.titleLine}>
          <ProjectIcon
            projectViewKey={project.viewKey}
            projectName={project.projectName}
            iconDataUri={iconDataUri}
          />
          <Text style={styles.name} numberOfLines={1}>
            {project.projectName}
          </Text>
          {timeAgo ? <Text style={styles.time}>{timeAgo}</Text> : null}
        </View>
        {/* A no-break space when empty, so a project with no agent yet keeps the card's height. */}
        <Text style={styles.summary} numberOfLines={1}>
          {summary || "\u00a0"}
        </Text>
      </ContextMenuTrigger>
      <ContextMenuContent align="start" width={200} testID={`${testID}-menu`}>
        <PinProjectMenuItem projectViewKey={project.viewKey} testID={`${testID}-pin`} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

const foregroundMutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const ThemedPin = withUnistyles(Pin);
const ThemedPinOff = withUnistyles(PinOff);
const pinLeadingIcon = <ThemedPin size={14} uniProps={foregroundMutedColorMapping} />;
const pinOffLeadingIcon = <ThemedPinOff size={14} uniProps={foregroundMutedColorMapping} />;

function PinProjectMenuItem({
  projectViewKey,
  testID,
}: {
  projectViewKey: string;
  testID: string;
}): ReactElement {
  const { t } = useTranslation();
  const isPinned = usePinnedProjectsStore((state) => state.pinnedViewKeys.includes(projectViewKey));
  const togglePin = usePinnedProjectsStore((state) => state.togglePin);
  const handleSelect = useCallback(() => togglePin(projectViewKey), [projectViewKey, togglePin]);
  return (
    <ContextMenuItem
      leading={isPinned ? pinOffLeadingIcon : pinLeadingIcon}
      onSelect={handleSelect}
      testID={testID}
    >
      {isPinned ? t("sidebar.project.actions.unpin") : t("sidebar.project.actions.pin")}
    </ContextMenuItem>
  );
}

// Half the gap between cards; each grid cell pads by it and the grid pulls back by it.
const CELL_INSET = 4;
const SCROLL_CARD_WIDTH = 220;

const styles = StyleSheet.create((theme) => ({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    margin: -CELL_INSET,
  },
  gridCell: {
    width: "33.333%",
    padding: CELL_INSET,
  },
  // Bleeds to the screen edges so a card scrolls out of view instead of being cut at the inset.
  scroll: {
    marginHorizontal: -theme.spacing[4],
    flexGrow: 0,
  },
  scrollRow: {
    paddingHorizontal: theme.spacing[4],
    gap: CELL_INSET * 2,
  },
  scrollCell: {
    width: SCROLL_CARD_WIDTH,
  },
  card: {
    flexGrow: 1,
    gap: theme.spacing[1],
    paddingVertical: theme.spacing[3],
    paddingHorizontal: theme.spacing[3],
    borderRadius: theme.borderRadius.xl,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface1,
  },
  cardHovered: {
    backgroundColor: theme.colors.surface2,
  },
  // One step above hover, as in the sidebar, so the selected card never reads as merely hovered.
  cardSelected: {
    backgroundColor: theme.colors.surface3,
    borderColor: theme.colors.borderAccent,
  },
  cardPressed: {
    opacity: 0.85,
  },
  // The native finger-down flash; the card's style resolves per press state, so the corners are
  // restated here.
  cardHighlight: {
    borderRadius: theme.borderRadius.xl,
    backgroundColor: theme.colors.surface2,
  },
  cardDisabled: {
    opacity: 0.6,
  },
  titleLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  name: {
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.base,
    color: theme.colors.foreground,
  },
  time: {
    flexShrink: 0,
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundExtraMuted,
  },
  // Indented past the icon, so the setup reads under the name.
  summary: {
    paddingLeft: theme.iconSize.md + theme.spacing[2],
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
  },
}));
