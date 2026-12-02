import { memo, useCallback, useMemo, useState, type ReactElement } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, CheckCircle2, GitFork } from "lucide-react-native";
import { StyleSheet } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { resolveSourceProjectKey } from "@/hooks/use-fork-agent";
import { useHosts } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import type { ContinueSuggestionItem } from "@/types/stream";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { parseProviderHint, type ContinueSource } from "./form-model";
import { useContinueOnHostStore } from "./store";
import {
  needsShowAll,
  resolveStartedHost,
  resolveSuggestionCardState,
  SUGGESTION_PREVIEW_LINES,
  type SuggestionCardState,
} from "./suggestion-card-state";
import {
  reportSuggestionOutcome,
  suggestionKey,
  useSuggestionReportsStore,
} from "./suggestion-reports";

interface SuggestionCardProps {
  serverId: string;
  agentId: string;
  item: ContinueSuggestionItem;
}

/** C2: an agent's suggestion to continue its work on another host, in its chat. */
export const ContinueSuggestionCard = memo(function ContinueSuggestionCard({
  serverId,
  agentId,
  item,
}: SuggestionCardProps): ReactElement {
  const { t } = useTranslation();
  const hosts = useHosts();
  const key = suggestionKey(serverId, item.suggestionId);
  const localStart = useSuggestionReportsStore((state) => state.starts[key] ?? null);
  const otherHostCount = hosts.filter((host) => host.serverId !== serverId).length;
  const cardState = resolveSuggestionCardState({ item, localStart, otherHostCount });

  if (cardState.kind === "started") {
    return (
      <StartedCard
        state={cardState}
        hosts={hosts}
        rememberedServerId={localStart?.destinationServerId ?? null}
      />
    );
  }
  if (cardState.kind === "dismissed") {
    return (
      <View style={styles.card} testID="continue-suggestion-card">
        <View style={styles.head}>
          <GitFork size={16} color={styles.icon.color} />
          <Text style={styles.title}>{t("continueOnHost.suggestion.notMoved")}</Text>
        </View>
      </View>
    );
  }
  return <WaitingCard serverId={serverId} agentId={agentId} item={item} state={cardState} />;
});

function StartedCard({
  state,
  hosts,
  rememberedServerId,
}: {
  state: Extract<SuggestionCardState, { kind: "started" }>;
  hosts: readonly { serverId: string; label: string }[];
  rememberedServerId: string | null;
}): ReactElement {
  const { t } = useTranslation();
  const destinationServerId = resolveStartedHost({
    hostLabel: state.hostLabel,
    agentId: state.agentId,
    hosts,
    rememberedServerId,
    hasAgent: (serverId, agentId) =>
      useSessionStore.getState().sessions[serverId]?.agents.has(agentId) === true,
  });
  const handleOpen = useCallback(() => {
    if (destinationServerId)
      navigateToAgent({ serverId: destinationServerId, agentId: state.agentId });
  }, [destinationServerId, state.agentId]);
  const openIcon = useMemo(() => <ArrowUpRight size={16} color={styles.icon.color} />, []);
  return (
    <View style={styles.card} testID="continue-suggestion-card">
      <View style={styles.head}>
        <CheckCircle2 size={16} color={styles.success.color} />
        <Text style={styles.title}>
          {t("continueOnHost.suggestion.startedOn", { host: state.hostLabel })}
        </Text>
      </View>
      <View style={styles.actions}>
        <Button
          variant="outline"
          leftIcon={openIcon}
          onPress={handleOpen}
          disabled={!destinationServerId}
          testID="continue-suggestion-open"
        >
          {t("continueOnHost.suggestion.open")}
        </Button>
      </View>
    </View>
  );
}

function WaitingCard({
  serverId,
  agentId,
  item,
  state,
}: SuggestionCardProps & {
  state: Extract<SuggestionCardState, { kind: "waiting" | "outdated" | "noHost" }>;
}): ReactElement {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [dismissError, setDismissError] = useState<string | null>(null);
  const sourceLabel = useHosts().find((host) => host.serverId === serverId)?.label ?? serverId;
  const canExpand = needsShowAll(item.prompt);
  const suggestedHost = state.kind === "noHost" ? null : state.suggestedHost;

  const handleToggle = useCallback(() => setExpanded((value) => !value), []);
  const handleContinue = useCallback(() => {
    const source = buildSuggestionSource({ serverId, sourceLabel, agentId, item });
    if (source) useContinueOnHostStore.getState().open(source);
  }, [agentId, item, serverId, sourceLabel]);
  const handleNotNow = useCallback(() => {
    setDismissing(true);
    setDismissError(null);
    reportSuggestionOutcome({
      sourceServerId: serverId,
      sourceAgentId: agentId,
      suggestionId: item.suggestionId,
      outcome: { kind: "dismissed" },
    })
      .catch(() =>
        setDismissError(t("continueOnHost.suggestion.reportFailed", { host: sourceLabel })),
      )
      .finally(() => setDismissing(false));
  }, [agentId, item.suggestionId, serverId, sourceLabel, t]);

  return (
    <View style={[styles.card, styles.waiting]} testID="continue-suggestion-card">
      <View style={styles.head}>
        <GitFork size={16} color={styles.icon.color} />
        <View style={styles.headText}>
          <Text style={styles.title}>{t("continueOnHost.title")}</Text>
          {suggestedHost ? (
            <Text style={styles.subtitle}>
              {t("continueOnHost.suggestion.suggested", { host: suggestedHost })}
            </Text>
          ) : null}
        </View>
      </View>
      <Text
        style={styles.briefing}
        numberOfLines={expanded ? undefined : SUGGESTION_PREVIEW_LINES}
        selectable
        testID="continue-suggestion-briefing"
      >
        {item.prompt.trim()}
      </Text>
      {canExpand && state.kind !== "noHost" ? (
        <View style={styles.toggleRow}>
          <Button
            variant="ghost"
            size="sm"
            onPress={handleToggle}
            testID="continue-suggestion-toggle"
          >
            {expanded
              ? t("continueOnHost.suggestion.showLess")
              : t("continueOnHost.suggestion.showAll")}
          </Button>
        </View>
      ) : null}
      {state.kind === "outdated" ? (
        <Text style={styles.note}>{t("continueOnHost.suggestion.updateApp")}</Text>
      ) : null}
      {state.kind === "noHost" ? (
        <Text style={styles.note}>{t("continueOnHost.suggestion.addHost")}</Text>
      ) : null}
      {dismissError ? <Text style={styles.error}>{dismissError}</Text> : null}
      <View style={styles.actions}>
        {state.kind === "noHost" ? null : (
          <Button
            variant="default"
            onPress={handleContinue}
            disabled={state.kind === "outdated"}
            testID="continue-suggestion-continue"
          >
            {t("continueOnHost.suggestion.continue")}
          </Button>
        )}
        <Button
          variant="outline"
          onPress={handleNotNow}
          loading={dismissing}
          testID="continue-suggestion-not-now"
        >
          {t("continueOnHost.suggestion.notNow")}
        </Button>
      </View>
    </View>
  );
}

/** The sheet's source: the briefing as context, the agent's hints as preselections. */
function buildSuggestionSource(input: {
  serverId: string;
  sourceLabel: string;
  agentId: string;
  item: ContinueSuggestionItem;
}): ContinueSource | null {
  const session = useSessionStore.getState().sessions[input.serverId];
  const agent = session?.agents.get(input.agentId) ?? session?.agentDetails.get(input.agentId);
  if (!agent) return null;
  const providerHint = parseProviderHint(input.item.hints?.provider);
  return {
    serverId: input.serverId,
    hostLabel: input.sourceLabel,
    agentId: input.agentId,
    cwd: agent.cwd,
    provider: providerHint?.provider ?? agent.provider,
    model: providerHint ? providerHint.model : (agent.runtimeInfo?.model ?? agent.model ?? null),
    projectKey: resolveSourceProjectKey({
      serverId: input.serverId,
      workspaceId: agent.workspaceId,
      agent,
    }),
    boundary: { messageId: null, cursor: null },
    context: input.item.prompt,
    contextTitle: null,
    suggestion: { id: input.item.suggestionId, hints: input.item.hints ?? null },
  };
}

const styles = StyleSheet.create((theme) => ({
  card: {
    marginVertical: theme.spacing[3],
    padding: theme.spacing[3],
    borderRadius: theme.spacing[2],
    borderWidth: 1,
    gap: theme.spacing[2],
    backgroundColor: theme.colors.surface1,
    borderColor: theme.colors.border,
  },
  waiting: {
    borderColor: theme.colors.accent,
  },
  head: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[2],
  },
  headText: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  subtitle: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  briefing: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    lineHeight: 20,
  },
  toggleRow: {
    flexDirection: "row",
    marginLeft: -theme.spacing[2],
  },
  note: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  error: {
    color: theme.colors.statusDanger,
    fontSize: theme.fontSize.sm,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing[2],
  },
  icon: {
    color: theme.colors.foregroundMuted,
  },
  success: {
    color: theme.colors.statusSuccess,
  },
}));
