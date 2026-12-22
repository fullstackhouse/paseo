import { useCallback, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Pin from "lucide-react-native/icons/pin";
import PinOff from "lucide-react-native/icons/pin-off";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { SettingsSection } from "@/components/settings/headings/settings-section";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import type { MenuTriggerState } from "@/components/ui/menu";
import { usePinnedProjectsStore } from "@/projects/pins/store";
import type { Theme } from "@/styles/theme";
import { formatCompactTimeAgo } from "@/utils/time";
import { ProjectIcon } from "./form/icons";
import type { RecentProjectChoice } from "./project-picker";

/**
 * "Recent projects": the host's latest projects as cards. Choosing one picks the project only; the
 * composer keeps its model, mode and thinking. `grid` sits under the composer on wide layouts;
 * `scroll` is a single swipeable row above the compact fields. Cards keep their
 * order when you pick, so one never moves under the pointer. Right click (long press on touch)
 * pins or unpins the card's project, for sidebars grouped by status that show no project rows.
 */
export function RecentProjectCards({
  kind = "recent",
  layout,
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
  choices: readonly RecentProjectChoice[];
  iconDataByProjectViewKey: Map<string, string | null>;
  selectedOptionId: string;
  disabled: boolean;
  onSelect: (choice: RecentProjectChoice) => void;
  style?: StyleProp<ViewStyle>;
}): ReactElement | null {
  const { t } = useTranslation();
  if (choices.length === 0) return null;
  const cards = choices.map((choice) => (
    <View key={choice.optionId} style={layout === "grid" ? styles.gridCell : styles.scrollCell}>
      <RecentProjectCard
        choice={choice}
        iconDataUri={iconDataByProjectViewKey.get(choice.project.viewKey) ?? null}
        selected={choice.optionId === selectedOptionId}
        disabled={disabled}
        onSelect={onSelect}
        testID={`new-workspace-${kind}-project-${choice.project.viewKey}`}
      />
    </View>
  ));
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

function RecentProjectCard({
  choice,
  iconDataUri,
  selected,
  disabled,
  onSelect,
  testID,
}: {
  choice: RecentProjectChoice;
  iconDataUri: string | null;
  selected: boolean;
  disabled: boolean;
  onSelect: (choice: RecentProjectChoice) => void;
  testID: string;
}): ReactElement {
  const { project, lastUsedAt } = choice;
  const timeAgo = lastUsedAt > 0 ? formatCompactTimeAgo(new Date(lastUsedAt)) : "";
  const handlePress = useCallback(() => onSelect(choice), [choice, onSelect]);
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
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <ContextMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <ContextMenuTrigger
        onPress={handlePress}
        disabled={disabled}
        style={cardStyle}
        highlightStyle={styles.cardHighlight}
        accessibilityRole="radio"
        accessibilityLabel={project.projectName}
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
}));
