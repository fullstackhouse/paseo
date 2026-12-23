import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { SettingsCard, SettingsSection, SettingsSwitch } from "@/components/settings";
import { useAppSettings } from "@/hooks/use-settings";

export function NewWorkspaceSection() {
  const { t } = useTranslation();
  const { settings, updateSettings } = useAppSettings();
  const changeApplyLastSetup = useCallback(
    (projectCardsApplyLastSetup: boolean) => void updateSettings({ projectCardsApplyLastSetup }),
    [updateSettings],
  );
  return (
    <SettingsSection title={t("newWorkspace.title")}>
      <SettingsCard>
        <SettingsSwitch
          label={t("settings.general.newWorkspace.applyLastSetup.label")}
          hint={t("settings.general.newWorkspace.applyLastSetup.description")}
          value={settings.projectCardsApplyLastSetup}
          onValueChange={changeApplyLastSetup}
        />
      </SettingsCard>
    </SettingsSection>
  );
}
