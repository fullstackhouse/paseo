import { open } from "node:fs/promises";
import { isAbsolute } from "node:path";

// A stable pre-input rejection contract for recovery controllers; never use for ambiguous failures.
export const CLAUDE_CREDENTIAL_REFRESH_DEFERRED =
  "CLAUDE_CREDENTIAL_REFRESH_DEFERRED: Claude credential refresh is waiting for this session's active work";

/** A daemon-owned file, replaced atomically by the host's credential controller. */
export async function readClaudeOAuthTokenFile(
  file: string,
  env: Record<string, string>,
): Promise<string> {
  if (!isAbsolute(file)) throw new Error("Claude OAuth token file must be an absolute path");
  if (
    [
      "ANTHROPIC_API_KEY",
      "ANTHROPIC_AUTH_TOKEN",
      "ANTHROPIC_BASE_URL",
      "CLAUDE_CODE_USE_BEDROCK",
      "CLAUDE_CODE_USE_VERTEX",
      "CLAUDE_CODE_USE_FOUNDRY",
      "CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR",
    ].some((key) => Boolean(env[key]))
  ) {
    throw new Error("Claude OAuth token file conflicts with alternative authentication");
  }
  // Bound the read and replace all filesystem errors: paths and token contents are secrets.
  try {
    const handle = await open(file, "r");
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > 8192) throw new Error();
      const buffer = Buffer.alloc(8193);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const token = buffer.subarray(0, bytesRead).toString("utf8").trim();
      if (bytesRead > 8192 || !/^sk-ant-oat01-[A-Za-z0-9_-]+$/.test(token)) throw new Error();
      return token;
    } finally {
      await handle.close();
    }
  } catch {
    throw new Error("Claude OAuth token file is missing, unreadable, or invalid");
  }
}
