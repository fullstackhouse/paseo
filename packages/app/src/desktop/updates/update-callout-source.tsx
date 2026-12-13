import Download from "lucide-react-native/icons/download";
import Gift from "lucide-react-native/icons/gift";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import FlaskConical from "lucide-react-native/icons/flask-conical";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { StyleSheet, useUnistyles, withUnistyles } from "react-native-unistyles";
import type { CommandCenterIconProps } from "@/command-center/contributions";
import { useCommandCenterActions } from "@/command-center/provider";
import {
  buildAppUpdateCheckContribution,
  buildTestBuildContributions,
  buildUpdateContribution,
} from "@/command-center/root-contributions";
import {
  type SidebarCalloutAction,
  SidebarCalloutDescriptionText,
} from "@/components/sidebar-callout";
import { useSidebarCallouts } from "@/contexts/sidebar-callout-context";
import { useToast } from "@/contexts/toast-context";
import { formatCheckResultToast } from "@/desktop/updates/desktop-app-updater";
import { formatVersionWithPrefix } from "@/desktop/updates/desktop-updates";
import {
  resolveUpdateCalloutDescriptor,
  type UpdateCalloutActionDescriptor,
  type UpdateCalloutBody,
} from "@/desktop/updates/resolve-update-callout";
import { useDesktopAppUpdater } from "@/desktop/updates/use-desktop-app-updater";
import { formatTestBuildLabel } from "@/desktop/updates/fsh-test-builds";
import { useConfirmFshRelease } from "@/desktop/updates/use-confirm-fsh-release";
import { useFshTestBuilds } from "@/desktop/updates/use-fsh-test-builds";
import { useInstallWhenIdle, useLocalHostActivity } from "@/desktop/updates/use-install-when-idle";
import { useAppSettings } from "@/hooks/use-settings";
import { useStableEvent } from "@/hooks/use-stable-event";
import { openChangelog } from "@/changelog";
import { confirmDialog } from "@/utils/confirm-dialog";
import { clearCommandCenterFocusRestoreElement } from "@/utils/command-center-focus-restore";

const CHECK_INTERVAL_MS = 30 * 60 * 1000;

const ThemedDownload = withUnistyles(Download, (theme) => ({
  color: theme.colors.foregroundMuted,
}));

const ThemedRefreshCw = withUnistyles(RefreshCw, (theme) => ({
  color: theme.colors.foregroundMuted,
}));

const ThemedFlaskConical = withUnistyles(FlaskConical, (theme) => ({
  color: theme.colors.foregroundMuted,
}));

function TestBuildIcon({ size }: CommandCenterIconProps) {
  return <ThemedFlaskConical size={size} strokeWidth={2.2} />;
}

function UpdateIcon({ size }: CommandCenterIconProps) {
  return <ThemedDownload size={size} strokeWidth={2.2} />;
}

function CheckUpdateIcon({ size }: CommandCenterIconProps) {
  return <ThemedRefreshCw size={size} strokeWidth={2.2} />;
}

function renderBody(body: UpdateCalloutBody, t: ReturnType<typeof useTranslation>["t"]): ReactNode {
  if (body.kind === "downloading") {
    return (
      <UpdateDownloadingDescription
        versionLabel={body.versionLabel ?? undefined}
        percent={body.percent}
        t={t}
      />
    );
  }
  if (body.kind === "installing") return t("desktop.updates.callout.installingDescription");
  if (body.kind === "error") return body.message;
  return (
    <UpdateAvailableDescription
      versionLabel={body.versionLabel ?? undefined}
      readyToInstall={body.kind === "waiting" || body.readyToInstall !== false}
      waitingMessage={body.kind === "waiting" ? body.message : undefined}
      t={t}
    />
  );
}

function materializeActions(
  actions: readonly UpdateCalloutActionDescriptor[],
  handlers: Record<UpdateCalloutActionDescriptor["role"], () => void>,
): SidebarCalloutAction[] {
  return actions.map((action) => ({
    label: action.label,
    onPress: handlers[action.role],
    variant: action.variant,
    disabled: action.disabled,
  }));
}

export function UpdateCalloutSource() {
  const { t } = useTranslation();
  const callouts = useSidebarCallouts();
  const toast = useToast();
  const { theme } = useUnistyles();
  const {
    isDesktopApp,
    updateMode,
    isLoadingSettings,
    status,
    availableUpdate,
    downloadProgress,
    errorMessage,
    checkForUpdates,
    installUpdate,
    isInstalling,
  } = useDesktopAppUpdater();
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoInstallWhenIdle = useAppSettings().settings.autoInstallUpdatesWhenIdle;
  // Per-version choice from the callout; overrides the setting for that version only.
  const [idleChoice, setIdleChoice] = useState<{ version: string; wait: boolean } | null>(null);
  const latestVersion = availableUpdate?.latestVersion ?? "";
  // FSH: only automatic mode installs by itself; notify mode leaves the update to the user.
  const waitingForIdle =
    status === "available" &&
    !isInstalling &&
    (idleChoice?.version === latestVersion
      ? idleChoice.wait
      : autoInstallWhenIdle && updateMode === "automatic");

  const install = useStableEvent(() => {
    void installUpdate();
  });
  const retry = useStableEvent(() => {
    void checkForUpdates();
  });
  const installWhenIdle = useStableEvent(() => {
    setIdleChoice({ version: latestVersion, wait: true });
  });
  const cancelWaiting = useStableEvent(() => {
    setIdleChoice({ version: latestVersion, wait: false });
  });
  // The palette shows no restart warning, so confirm before stopping agents.
  const confirmAndInstall = useStableEvent(() => {
    clearCommandCenterFocusRestoreElement();
    void confirmDialog({
      title: t("settings.about.updates.installTitle"),
      message: t("settings.about.updates.installMessage"),
      confirmLabel: t("settings.about.updates.installConfirm"),
      cancelLabel: t("common.actions.cancel"),
    })
      .then((confirmed) => {
        if (confirmed) install();
        return;
      })
      .catch((error) => {
        console.error("[Updates] Failed to open app update confirmation", error);
      });
  });
  // Runs on this source's updater, so a found update shows up here as Update Paseo and the callout.
  // Quiet errors: a failed check reports in the toast only; "Update failed" stays for failed installs.
  const { info: testBuilds } = useFshTestBuilds();
  const installedTestBuild = testBuilds?.installedTestBuild ?? null;
  const confirmFshRelease = useConfirmFshRelease(installUpdate);
  const checkFromPalette = useStableEvent(async () => {
    // FSH fork: a test build has no updates until it goes back to stable.
    if (installedTestBuild) {
      toast.show(
        t("desktop.updates.testBuilds.checkOnTestBuild", {
          build: formatTestBuildLabel(installedTestBuild),
        }),
      );
      return;
    }
    // The next toast replaces this one, so the result needs no explicit dismiss.
    toast.show(t("desktop.updates.status.checking"), { durationMs: null });
    const result = await checkForUpdates({ quietErrors: true });
    const { kind, message } = formatCheckResultToast(result, formatVersionWithPrefix);
    if (kind === "error") toast.error(message);
    else toast.show(message, { variant: "success" });
  });
  const commandCenterActions = useMemo(() => {
    const labels = { section: t("shell.commandCenter.actions") };
    const check = buildAppUpdateCheckContribution({
      isDesktopApp,
      status,
      isInstalling,
      labels: { ...labels, title: t("shell.commandCenter.checkPaseoUpdates") },
      icon: CheckUpdateIcon,
      check: checkFromPalette,
    });
    const contribution = buildUpdateContribution({
      isDesktopApp,
      status,
      isInstalling,
      versionLabel: latestVersion ? `v${latestVersion.replace(/^v/i, "")}` : null,
      labels: { ...labels, title: t("shell.commandCenter.updatePaseo") },
      icon: UpdateIcon,
      install: confirmAndInstall,
    });
    const testBuildEntries = buildTestBuildContributions({
      isDesktopApp,
      isInstalling,
      installedTag: testBuilds?.installedTag ?? null,
      onTestBuild: installedTestBuild !== null,
      builds: (testBuilds?.testBuilds ?? []).map((build) => ({
        tag: build.tag,
        label: formatTestBuildLabel(build),
      })),
      labels: {
        ...labels,
        installTestBuild: t("desktop.updates.testBuilds.installTestBuild"),
        backToStable: t("desktop.updates.testBuilds.backToStableBuild"),
      },
      icon: TestBuildIcon,
      install: (tag) => {
        const build = testBuilds?.testBuilds.find((entry) => entry.tag === tag);
        if (build) confirmFshRelease({ kind: "test", build });
      },
      backToStable: () => confirmFshRelease({ kind: "stable" }),
    });
    return [check, contribution, ...testBuildEntries].filter((entry) => entry !== null);
  }, [
    checkFromPalette,
    confirmAndInstall,
    confirmFshRelease,
    installedTestBuild,
    isDesktopApp,
    isInstalling,
    latestVersion,
    status,
    t,
    testBuilds,
  ]);
  useCommandCenterActions({
    sourceId: "desktop-update",
    enabled: commandCenterActions.length > 0,
    actions: commandCenterActions,
  });
  const localHostActivity = useLocalHostActivity();
  useInstallWhenIdle({ activity: localHostActivity, enabled: waitingForIdle, onIdle: install });
  useEffect(() => {
    if (!isDesktopApp || isLoadingSettings || updateMode === "off") return;

    void checkForUpdates({ intent: "automatic", silent: true });

    intervalRef.current = setInterval(() => {
      void checkForUpdates({ intent: "automatic", silent: true });
    }, CHECK_INTERVAL_MS);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [isDesktopApp, isLoadingSettings, updateMode, checkForUpdates]);

  useEffect(() => {
    const descriptor = resolveUpdateCalloutDescriptor({
      isDesktopApp,
      status,
      isInstalling,
      availableUpdate,
      downloadProgress,
      errorMessage,
      waitingForIdle,
      localHostActivity,
    });
    if (!descriptor) return;

    return callouts.show({
      id: descriptor.id,
      dismissalKey: descriptor.dismissalKey,
      priority: descriptor.priority,
      title: descriptor.title,
      description: renderBody(descriptor.body, t),
      icon: descriptor.showGiftIcon ? (
        <Gift size={theme.iconSize.sm} color={theme.colors.foregroundMuted} />
      ) : undefined,
      variant: descriptor.variant,
      actions: materializeActions(descriptor.actions, {
        changelog: openChangelog,
        install,
        installWhenIdle,
        retry,
      }),
      // Dismissing a waiting update also stops the wait.
      onDismiss: waitingForIdle ? cancelWaiting : undefined,
      testID: descriptor.testID,
    });
  }, [
    availableUpdate,
    callouts,
    cancelWaiting,
    downloadProgress,
    errorMessage,
    install,
    installWhenIdle,
    isDesktopApp,
    isInstalling,
    localHostActivity,
    retry,
    status,
    waitingForIdle,
    theme.colors.foregroundMuted,
    theme.iconSize.sm,
    t,
  ]);

  return null;
}

function formatAvailableSummary(
  t: ReturnType<typeof useTranslation>["t"],
  versionLabel: string | undefined,
  readyToInstall: boolean,
): string {
  if (readyToInstall) {
    return versionLabel
      ? t("desktop.updates.callout.versionReady", { version: versionLabel })
      : t("desktop.updates.callout.newVersionReady");
  }
  return versionLabel
    ? t("desktop.updates.callout.versionAvailable", { version: versionLabel })
    : t("desktop.updates.callout.newVersionAvailable");
}

function UpdateAvailableDescription({
  versionLabel,
  readyToInstall,
  waitingMessage,
  t,
}: {
  versionLabel?: string;
  readyToInstall: boolean;
  waitingMessage?: string;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const summary = formatAvailableSummary(t, versionLabel, readyToInstall);

  return (
    <>
      <SidebarCalloutDescriptionText>{summary}</SidebarCalloutDescriptionText>
      {waitingMessage ? (
        <SidebarCalloutDescriptionText>{waitingMessage}</SidebarCalloutDescriptionText>
      ) : null}
      <SidebarCalloutDescriptionText>
        {t("desktop.updates.callout.restartWarning")}
      </SidebarCalloutDescriptionText>
    </>
  );
}

function UpdateDownloadingDescription({
  versionLabel,
  percent,
  t,
}: {
  versionLabel?: string;
  percent: number;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const clampedPercent = Math.max(0, Math.min(100, percent));
  const accessibilityValue = useMemo(
    () => ({ min: 0, max: 100, now: clampedPercent }),
    [clampedPercent],
  );
  const progressFillStyle = useMemo(
    () => [styles.progressFill, { width: `${clampedPercent}%` as const }],
    [clampedPercent],
  );
  return (
    <View style={styles.progressContainer}>
      <SidebarCalloutDescriptionText>
        {versionLabel
          ? t("desktop.updates.callout.downloadingVersionDescription", {
              version: versionLabel,
              percent: clampedPercent,
            })
          : t("desktop.updates.callout.downloadingDescription", { percent: clampedPercent })}
      </SidebarCalloutDescriptionText>
      <View
        style={styles.progressTrack}
        accessibilityRole="progressbar"
        accessibilityValue={accessibilityValue}
      >
        <View style={progressFillStyle} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  progressContainer: {
    gap: theme.spacing[2],
  },
  progressTrack: {
    height: 4,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.surface3,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.accent,
  },
}));
