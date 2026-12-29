import { useMemo, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import {
  groupWorkspaceRows,
  type GroupBy,
  type WorkspaceRow,
  type WorkspaceSection,
} from "./model";
import { WorkspaceRowView } from "./row-view";

export function WorkspacesList({
  rows,
  groupBy,
  stacked,
  visibleSteps,
  showHost,
  selectedKey,
  onOpen,
}: {
  rows: readonly WorkspaceRow[];
  groupBy: GroupBy;
  stacked: boolean;
  visibleSteps: number;
  showHost: boolean;
  selectedKey: string | null;
  onOpen: (key: string) => void;
}): ReactElement {
  const { t } = useTranslation();
  const sections = useMemo(() => groupWorkspaceRows(rows, groupBy), [groupBy, rows]);
  const nothingForYou = !rows.some((row) => row.group === "needs_you");
  return (
    <View style={styles.sections}>
      {nothingForYou ? (
        <Text style={styles.quiet} testID="workspaces-nothing-needs-you">
          {t("workspacesScreen.nothingNeedsYou")}
        </Text>
      ) : null}
      {sections.map((section) => (
        <View key={section.key} testID={`workspaces-section-${section.key}`}>
          <SectionHeading section={section} />
          {section.rows.map((row) => (
            <WorkspaceRowView
              key={row.key}
              row={row}
              stacked={stacked}
              visibleSteps={visibleSteps}
              showGroup={groupBy === "project"}
              showHost={showHost}
              selected={row.key === selectedKey}
              onOpen={onOpen}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

function SectionHeading({ section }: { section: WorkspaceSection }): ReactElement {
  const { t } = useTranslation();
  const title = section.group
    ? t(`workspacesScreen.group.${section.group}`)
    : (section.projectName ?? t("workspacesScreen.noProject"));
  return (
    <Text
      accessibilityRole="header"
      style={[styles.heading, section.group === "needs_you" ? styles.needsYou : null]}
    >
      {`${title} · ${section.rows.length}`}
    </Text>
  );
}

const styles = StyleSheet.create((theme) => ({
  sections: { gap: theme.spacing[6] },
  heading: {
    paddingHorizontal: theme.spacing[4],
    paddingBottom: theme.spacing[1],
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.foregroundMuted,
  },
  needsYou: { color: theme.colors.statusWarning },
  quiet: {
    paddingHorizontal: theme.spacing[4],
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
  },
}));
