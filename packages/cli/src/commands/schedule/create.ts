import type { Command } from "commander";
import type { AgentProfile } from "@getpaseo/protocol/agent-profile";
import type { SingleResult } from "../../output/index.js";
import { scheduleSchema } from "./schema.js";
import {
  assertProfileStandsAlone,
  connectScheduleClient,
  fetchScheduleProfile,
  parseScheduleCreateInput,
  requireScheduleDescriptionSupport,
  toScheduleCommandError,
  toScheduleRow,
  type ScheduleCommandOptions,
  type ScheduleRow,
} from "./shared.js";

export interface ScheduleCreateOptions extends ScheduleCommandOptions {
  every?: string;
  cron?: string;
  timezone?: string;
  name?: string;
  description?: string;
  target?: string;
  profile?: string;
  provider?: string;
  mode?: string;
  thinking?: string;
  cwd?: string;
  isolation?: string;
  archiveOnFinish?: boolean;
  maxRuns?: string;
  expiresIn?: string;
  runNow?: boolean;
}

export async function runCreateCommand(
  prompt: string,
  options: ScheduleCreateOptions,
  command: Command,
): Promise<SingleResult<ScheduleRow>> {
  const runNowSource = command.getOptionValueSource("runNow");
  const runNow = runNowSource === "cli" ? Boolean(options.runNow) : undefined;
  assertProfileStandsAlone(options);
  const parseInput = (profile?: AgentProfile) =>
    parseScheduleCreateInput({
      prompt,
      profile,
      every: options.every,
      cron: options.cron,
      timezone: options.timezone,
      name: options.name,
      description: options.description,
      target: options.target,
      provider: options.provider,
      mode: options.mode,
      thinking: options.thinking,
      cwd: options.cwd,
      isolation: options.isolation,
      archiveOnFinish: options.archiveOnFinish,
      daemonTarget: options.daemonTarget,
      maxRuns: options.maxRuns,
      expiresIn: options.expiresIn,
      runNow,
    });
  // Without a profile nothing needs the host, so bad flags fail before connecting.
  const parsed = options.profile === undefined ? parseInput() : null;
  const { client } = await connectScheduleClient(options.daemonTarget);
  try {
    const input = parsed ?? parseInput(await fetchScheduleProfile(client, options.profile ?? ""));
    requireScheduleDescriptionSupport(client, input);
    const payload = await client.scheduleCreate(input);
    if (payload.error || !payload.schedule) {
      throw new Error(payload.error ?? "Schedule creation failed");
    }
    return {
      type: "single",
      data: toScheduleRow(payload.schedule),
      schema: scheduleSchema,
    };
  } catch (error) {
    throw toScheduleCommandError("SCHEDULE_CREATE_FAILED", "create schedule", error);
  } finally {
    await client.close().catch(() => {});
  }
}
