import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type pino from "pino";

/** Upload directories with this prefix hold screen recordings: video, screenshots, whatever was on screen. */
export const SCREEN_RECORDING_ID_PREFIX = "recording_";

const DAY_MS = 24 * 60 * 60 * 1000;
export const SCREEN_RECORDING_RETENTION_MS = 30 * DAY_MS;

/** Deletes screen recordings uploaded more than 30 days before `now`. Returns the deleted directory names. */
export async function deleteExpiredScreenRecordings(input: {
  paseoHome: string;
  now: number;
}): Promise<string[]> {
  const uploadsDir = join(input.paseoHome, "uploads");
  const entries = await readdir(uploadsDir, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  const deleted: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(SCREEN_RECORDING_ID_PREFIX)) continue;
    const path = join(uploadsDir, entry.name);
    const { mtimeMs } = await stat(path);
    if (input.now - mtimeMs <= SCREEN_RECORDING_RETENTION_MS) continue;
    await rm(path, { recursive: true, force: true });
    deleted.push(entry.name);
  }
  return deleted;
}

/** Runs the cleanup now and once a day. Returns a function that stops it. */
export function startScreenRecordingRetention(input: {
  paseoHome: string;
  logger: pino.Logger;
}): () => void {
  const run = async () => {
    try {
      const deleted = await deleteExpiredScreenRecordings({
        paseoHome: input.paseoHome,
        now: Date.now(),
      });
      if (deleted.length > 0) {
        input.logger.info({ count: deleted.length }, "Deleted expired screen recordings");
      }
    } catch (error) {
      input.logger.warn({ err: error }, "Failed to delete expired screen recordings");
    }
  };
  void run();
  const timer = setInterval(() => void run(), DAY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
