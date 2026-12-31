import { useCallback, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { WorkspaceSummaryEntryView } from "@/plugins/workspace-summary/entry-view";
import {
  useWorkspaceSummaryItems,
  type WorkspaceSummaryItem,
} from "@/plugins/workspace-summary/store";
import type { WorkspaceMove, WorkspaceRow } from "./model";

/** What waits on you in one workspace. What a plugin asks is answered here, as in Overview. */
export function YourMove({ row }: { row: WorkspaceRow }): ReactElement | null {
  const { t } = useTranslation();
  const items = useWorkspaceSummaryItems(row.serverId, row.workspaceId);
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  if (row.moves.length === 0) return null;
  const moves = row.moves.map((move) => ({
    move,
    // An offline host can't take an answer.
    item: row.offline ? null : answerableItem(move, items),
  }));
  const answerable = moves.flatMap(({ move, item }) => (item ? [move.key] : []));
  const openKey = openMove(answerable, chosen);
  // Pinned once open, so one that arrives above it doesn't close a half-written answer.
  if (openKey !== null && openKey !== chosen) setChosen(openKey);
  return (
    <View style={styles.section} testID="workspaces-details-moves">
      <Text style={styles.heading}>{t("panels.overview.yourMove")}</Text>
      {moves.map(({ move, item }) =>
        item && move.entry ? (
          <AnswerableMove
            key={move.key}
            title={move.title}
            moveKey={move.key}
            entryId={move.entry.entryId}
            item={item}
            first={move.key === answerable[0]}
            open={move.key === openKey}
            onOpenChange={setChosen}
          />
        ) : (
          <MoveTitle key={move.key} title={move.title} />
        ),
      )}
    </View>
  );
}

/** The one shown open: the human's pick while it lasts, else the first; null when they closed it. */
function openMove(answerable: readonly string[], chosen: string | null | undefined): string | null {
  if (chosen === null) return null;
  if (chosen !== undefined && answerable.includes(chosen)) return chosen;
  return answerable[0] ?? null;
}

function answerableItem(
  move: WorkspaceMove,
  items: readonly WorkspaceSummaryItem[],
): WorkspaceSummaryItem | null {
  const { entry } = move;
  if (!entry) return null;
  const item = items.find(
    ({ pluginId, itemId }) => pluginId === entry.pluginId && itemId === entry.itemId,
  );
  return item?.EntryComponent ? item : null;
}

function AnswerableMove({
  title,
  moveKey,
  entryId,
  item,
  first,
  open,
  onOpenChange,
}: {
  title: string;
  moveKey: string;
  entryId: string;
  item: WorkspaceSummaryItem;
  first: boolean;
  open: boolean;
  onOpenChange: (key: string | null) => void;
}): ReactElement {
  const onExpandedChange = useCallback(
    (expanded: boolean) => onOpenChange(expanded ? moveKey : null),
    [moveKey, onOpenChange],
  );
  return (
    <WorkspaceSummaryEntryView
      item={item}
      entryId={entryId}
      defaultExpanded={first}
      expanded={open}
      onExpandedChange={onExpandedChange}
    >
      <MoveTitle title={title} />
    </WorkspaceSummaryEntryView>
  );
}

function MoveTitle({ title }: { title: string }): ReactElement {
  return <Text style={styles.move}>{title}</Text>;
}

const styles = StyleSheet.create((theme) => ({
  section: { gap: theme.spacing[2] },
  heading: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
  move: { fontSize: theme.fontSize.sm, color: theme.colors.statusWarning },
}));
