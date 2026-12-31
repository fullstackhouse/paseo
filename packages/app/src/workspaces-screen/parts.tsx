import { useMemo, type ReactElement } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Text } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { useTimeAgo } from "@/hooks/use-time-ago";
import { useStatusRequest } from "@/workspace-plan/use-status-request";
import type { WorkspaceRow } from "./model";

/** A label replaces what a row or card holds, so it has to say the parts you decide by. */
export function rowLabel(row: WorkspaceRow, about: string | undefined, t: TFunction): string {
  const [move] = row.moves;
  const [waitsFor] = row.waitsFor;
  return [
    row.name,
    t(`workspacesScreen.group.${row.group}`),
    about,
    move ? `${t("workspacesScreen.you")}: ${move.title}` : null,
    !move && waitsFor ? `${t("workspacesScreen.waitsFor")}: ${waitsFor}` : null,
    row.outdated ? t("workspacesScreen.outdated") : null,
  ]
    .filter(Boolean)
    .join(", ");
}

/** Whether to offer asking the agent for the status it never gave. */
export function lacksStatus(row: WorkspaceRow): boolean {
  return row.status === null && row.hasAgent && !row.offline;
}

export function SectionHeading({
  title,
  count,
  needsYou,
}: {
  title: string;
  count: number;
  needsYou: boolean;
}): ReactElement {
  return (
    <Text accessibilityRole="header" style={[styles.heading, needsYou ? styles.warning : null]}>
      {title}
      <Text style={styles.count}>{`  ${count}`}</Text>
    </Text>
  );
}

export function StatusAge({ updatedAt }: { updatedAt: number }): ReactElement {
  const date = useMemo(() => new Date(updatedAt), [updatedAt]);
  return <Text>{useTimeAgo(date)}</Text>;
}

export function AskForStatus({ row }: { row: WorkspaceRow }): ReactElement | null {
  const { t } = useTranslation();
  const request = useStatusRequest({
    serverId: row.serverId,
    workspaceId: row.workspaceId,
    agentId: null,
  });
  if (!request) return null;
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={request.pending}
      onPress={request.send}
      testID={`workspaces-ask-status-${row.key}`}
    >
      {t("panels.overview.askForStatus")}
    </Button>
  );
}

const styles = StyleSheet.create((theme) => ({
  heading: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.foreground,
  },
  warning: { color: theme.colors.statusWarning },
  count: { fontWeight: theme.fontWeight.normal, color: theme.colors.foregroundMuted },
}));
