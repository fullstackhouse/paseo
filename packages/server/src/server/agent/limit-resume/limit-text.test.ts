import { describe, expect, it } from "vitest";
import { agentLimitAccount, limitAccount, parseLimitReset } from "./limit-text.js";

// 2026-12-03 10:00 in Warsaw (UTC+1).
const NOW = Date.parse("2026-12-03T09:00:00Z");

describe("parseLimitReset", () => {
  it.each([
    [
      "You've hit your weekly limit · resets Dec 7 at 2pm (Europe/Warsaw)",
      "2026-12-07T13:00:00.000Z",
    ],
    ["You've hit your session limit · resets 5:10pm (Europe/Warsaw)", "2026-12-03T16:10:00.000Z"],
    // Already past today in Warsaw, so tomorrow.
    ["You've hit your weekly limit · resets 9am (Europe/Warsaw)", "2026-12-04T08:00:00.000Z"],
    [
      "You've hit your monthly spend limit · raise it at claude.ai/settings/usage · your weekly limit resets Dec 4 at 12pm (Europe/Warsaw)",
      "2026-12-04T11:00:00.000Z",
    ],
    // New Year: a date earlier in the year than now is next year's.
    [
      "You've hit your weekly limit · resets Jan 2 at 1am (Europe/Warsaw)",
      "2027-01-02T00:00:00.000Z",
    ],
    ["Claude AI usage limit reached|1796900000", "2026-12-10T10:53:20.000Z"],
    ["You've hit your weekly limit · resets Dec 7 at 2pm", "2026-12-07T14:00:00.000Z"],
    // Codex on another day: ordinal day, comma, year (codex-rs format_retry_timestamp).
    [
      "You've hit your usage limit. Upgrade to Plus to continue using Codex, or try again at Dec 5th, 2026 3:05 PM.",
      "2026-12-05T15:05:00.000Z",
    ],
    [
      "You've hit your usage limit. Try again at Jan 1st, 2027 12:00 AM.",
      "2027-01-01T00:00:00.000Z",
    ],
    // Codex, in the daemon's zone.
    [
      "You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro) or try again at 3:05 PM.",
      "2026-12-03T15:05:00.000Z",
    ],
    // Just passed (printed to the minute, read seconds later): that instant, not tomorrow.
    ["You've hit your session limit · resets 9:55am (Europe/Warsaw)", "2026-12-03T08:55:00.000Z"],
  ])("%s → %s", (text, expected) => {
    expect(parseLimitReset(text, NOW, "UTC")).toBe(expected);
  });

  it.each([
    "You've hit your monthly spend limit · raise it at claude.ai/settings/usage",
    "Credit balance is too low",
    "You've hit your weekly limit · resets Dec 7 at 2pm (Not/AZone)",
  ])("%j has no reset time", (text) => {
    expect(parseLimitReset(text, NOW)).toBeNull();
  });
});

describe("limitAccount", () => {
  it("groups agents by provider family and the login they run under", () => {
    const base = { HOME: "/home/a", PATH: "/bin" };
    expect(limitAccount("claude", base)).toBe(limitAccount("claude/opus", { ...base, PATH: "/x" }));
    expect(limitAccount("claude", base)).not.toBe(limitAccount("codex", base));
    expect(limitAccount("claude", base)).not.toBe(
      limitAccount("claude", { ...base, CLAUDE_CONFIG_DIR: "/home/a/.claude-work" }),
    );
    expect(limitAccount("claude", base)).not.toBe(
      limitAccount("claude", { ...base, CLAUDE_CODE_OAUTH_TOKEN: "t" }),
    );
    expect(limitAccount("claude", base)).not.toContain("/home/a");
  });

  it("keeps models apart, since Claude has per-model weekly limits", () => {
    const base = { HOME: "/home/a" };
    expect(limitAccount("claude", base, "opus")).not.toBe(limitAccount("claude", base, "sonnet"));
    expect(limitAccount("claude", base, "opus")).toBe(limitAccount("claude", base, "opus"));
  });
});

describe("agentLimitAccount", () => {
  it("reads the agent's own launch env and model, not whatever session happens to be open", () => {
    const base = { HOME: "/home/a" };
    const agent = {
      provider: "claude",
      launchEnv: { CLAUDE_CONFIG_DIR: "/w" },
      config: { model: "opus" },
    };
    expect(agentLimitAccount(agent, base)).toBe(
      limitAccount("claude", { HOME: "/home/a", CLAUDE_CONFIG_DIR: "/w" }, "opus"),
    );
    expect(agentLimitAccount({ ...agent, launchEnv: undefined }, base)).toBe(
      limitAccount("claude", base, "opus"),
    );
  });
});
