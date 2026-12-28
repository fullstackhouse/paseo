import type { Command } from "commander";
import type { InspectRow, ListResult } from "../../output/index.js";
import { createScheduleInspectRows, createScheduleInspectSchema } from "./schema.js";
import {
  assertProfileStandsAlone,
  connectScheduleClient,
  fetchScheduleProfile,
  parseScheduleUpdateInput,
  requireNewAgentSchedule,
  requireScheduleDescriptionSupport,
  toScheduleCommandError,
  type ScheduleCommandOptions,
} from "./shared.js";

export interface ScheduleUpdateOptions extends ScheduleCommandOptions {
  every?: string;
  cron?: string;
  timezone?: string;
  name?: string;
  description?: string;
  prompt?: string;
  /** false for --no-profile. */
  profile?: string | false;
  provider?: string;
  model?: string;
  mode?: string;
  cwd?: string;
  isolation?: string;
  archiveOnFinish?: boolean;
  maxRuns?: string | false;
  expiresIn?: string | false;
}

export async function runUpdateCommand(
  id: string,
  options: ScheduleUpdateOptions,
  _command: Command,
): Promise<ListResult<InspectRow>> {
  assertProfileStandsAlone(options);
  const { profile } = options;
  const input = parseScheduleUpdateInput({
    daemonTarget: options.daemonTarget,
    id,
    every: options.every,
    cron: options.cron,
    timezone: options.timezone,
    name: options.name,
    description: options.description,
    prompt: options.prompt,
    // The name becomes an id once the host is connected.
    profileId: profile === false ? null : profile,
    provider: options.provider,
    model: options.model,
    mode: options.mode,
    cwd: options.cwd,
    isolation: options.isolation,
    archiveOnFinish: options.archiveOnFinish,
    maxRuns: options.maxRuns === false ? undefined : options.maxRuns,
    expiresIn: options.expiresIn === false ? undefined : options.expiresIn,
    clearMaxRuns: options.maxRuns === false,
    clearExpires: options.expiresIn === false,
  });
  const { client } = await connectScheduleClient(options.daemonTarget);
  try {
    requireScheduleDescriptionSupport(client, input);
    if (typeof profile === "string") {
      const { id: profileId } = await fetchScheduleProfile(client, profile);
      input.newAgentConfig = { ...input.newAgentConfig, profileId };
    }
    await requireNewAgentSchedule(client, id);
    const payload = await client.scheduleUpdate(input);
    if (payload.error || !payload.schedule) {
      throw new Error(payload.error ?? `Failed to update schedule: ${id}`);
    }
    return {
      type: "list",
      data: createScheduleInspectRows(payload.schedule),
      schema: createScheduleInspectSchema(payload.schedule),
    };
  } catch (error) {
    throw toScheduleCommandError("SCHEDULE_UPDATE_FAILED", "update schedule", error);
  } finally {
    await client.close().catch(() => {});
  }
}
