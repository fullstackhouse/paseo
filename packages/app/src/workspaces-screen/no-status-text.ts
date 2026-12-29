import type { TFunction } from "i18next";
import type { WorkspaceRow } from "./model";

/** Why a row has no status. */
export function noStatusText(row: WorkspaceRow, t: TFunction): string {
  if (!row.hasAgent) return t("workspacesScreen.noAgent");
  return row.offline
    ? t("workspacesScreen.hostOffline", { host: row.hostLabel })
    : t("panels.overview.noStatus");
}
