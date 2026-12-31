import { useMemo, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { groupWorkspaceRows, type GroupBy, type WorkspaceRow } from "./model";
import { SectionHeading } from "./parts";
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
          <SectionHeading
            title={
              section.group
                ? t(`workspacesScreen.group.${section.group}`)
                : (section.projectName ?? t("workspacesScreen.noProject"))
            }
            count={section.rows.length}
            needsYou={section.group === "needs_you"}
          />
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

const styles = StyleSheet.create((theme) => ({
  sections: { gap: theme.spacing[6] },
  section: { gap: theme.spacing[2] },
  quiet: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
  },
}));
