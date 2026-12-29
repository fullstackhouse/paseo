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
  showHost,
  selectedKey,
  nothingNeedsYou,
  onOpen,
}: {
  rows: readonly WorkspaceRow[];
  groupBy: GroupBy;
  stacked: boolean;
  showHost: boolean;
  selectedKey: string | null;
  /** Of every workspace, not only the rows shown. */
  nothingNeedsYou: boolean;
  onOpen: (key: string) => void;
}): ReactElement {
  const { t } = useTranslation();
  const sections = useMemo(() => groupWorkspaceRows(rows, groupBy), [groupBy, rows]);
  return (
    <View style={styles.sections}>
      {nothingNeedsYou ? (
        <Text style={styles.quiet} testID="workspaces-nothing-needs-you">
          {t("workspacesScreen.nothingNeedsYou")}
        </Text>
      ) : null}
      {sections.map((section) => (
        <View key={section.key} style={styles.section} testID={`workspaces-section-${section.key}`}>
          <SectionHeading section={section} />
          {section.rows.map((row) => (
            <WorkspaceRowView
              key={row.key}
              row={row}
              stacked={stacked}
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
      {title}
      <Text style={styles.count}>{`  ${section.rows.length}`}</Text>
    </Text>
  );
}

const styles = StyleSheet.create((theme) => ({
  sections: { gap: theme.spacing[6] },
  section: { gap: theme.spacing[2] },
  heading: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.foreground,
  },
  needsYou: { color: theme.colors.statusWarning },
  count: { fontWeight: theme.fontWeight.normal, color: theme.colors.foregroundMuted },
  quiet: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
  },
}));
