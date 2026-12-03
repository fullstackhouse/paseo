# Approach: the status quo — Codex's Chrome skill, or Claude in Chrome

Verdict: **keep as the stopgap, don't build on it.** Back to the [index](README.md).

## What it is

- **Codex's Chrome skill.** A Codex agent drives the owner's real, signed-in Chrome through OpenAI's Chrome extension.
  Proven 2026-10-23: creating a Slack incoming webhook on an FSH Slack app. Codex grouped and labeled its tab, then
  stopped for the owner to click the OAuth consent himself. This is the owner's working rule today: anything behind
  his web logins goes to a Codex agent (FSH memory note `codex-drives-real-chrome`).
- **Claude in Chrome.** Anthropic's extension; Claude Code gets `mcp__claude-in-chrome__*` tools that act in the
  owner's real Chrome with his sign-ins, with per-site permissions. Claude sessions started by Paseo on the Mac often
  don't have these tools. Related reports: getpaseo/paseo#8913 (Claude Chrome inside Paseo) and
  anthropics/claude-code#88057 (shared browser selection), both cited by #127.

## What it gets right

Real profile, real 1Password, passkeys work, Chrome's own UI shows what the agent is doing, nothing to build.

## Why not build on it

- One provider each. Codex for one, Claude for the other; the other providers Paseo runs (OpenCode, others) get
  nothing.
- Mac only: reaches only agents running on the Mac, never a work-box agent.
- Consent and approvals live in the extension, outside Paseo's permissions and asks, so nothing reaches the phone.
- Schedules can't use it safely: no fail-fast, no Paseo record of what it touched.
- Codex sessions on the Mac may lack `PASEO_AGENT_ID`, so `ask_create` fails from them; the parent agent has to file
  asks for them.

## Phase 0 check (open)

Can Claude in Chrome be turned on for Paseo-started Claude agents on the Mac? If yes, Mac-local Claude agents stop
needing the Codex detour for free. Document the answer, and the "signed-in task → Codex or Claude in Chrome" rule,
in `public-docs/browser-when.md`.
