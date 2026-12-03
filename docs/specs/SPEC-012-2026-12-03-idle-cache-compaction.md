# Spec: idle-cache compaction

Status: spec only; not built. Upstreamable. The idea comes from OpenBot, which is PolyForm
Noncommercial: only the idea is used here, no code.

## Problem

An idle Claude Code agent keeps its whole conversation in Anthropic's prompt cache. The cache lives
one hour after the agent's last request (Claude Code asks for 1h on the Mac; work-box pins it since
fsh-monorepo #657). When the human comes back later than that, the next turn writes the whole
context to the cache again at 2x the input price. Our idle agents hold 458k tokens on average (1M
context windows), so each return costs about $3.70 at Opus 5.5 list prices before the agent does
anything.

## Idea

Compact just before the cache expires. At 90% of the TTL (54 min for 1h), an idle agent with more
than 200k tokens of context gets `/compact`. That call reads the context from the still-warm cache
(0.1x input) and writes a ~5k summary. When the human comes back, the next turn writes only the
system prompt and the summary, about 100k for us. If the human comes back within an hour of the
compaction, the system prompt is still cached and only the summary is written.

## What it saves

Measured with a per-gap pass over the same transcripts `scripts/session-review/cost.py` reads
(fsh-monorepo), root sessions only, at API list prices. Mac: 14 days (19 Nov to 3 Dec). work-box: 2
days, all before the 1h pin, so its gaps are counted as if the TTL were 1h.

- **Idle-expiry rewrites today.** Mac: 49 a day, $137 (43 on a 1h cache, 6 on 5m); 37 of them above
  200k, $124. work-box: 67 a day, $135, almost all on the 5-minute cache. The 1h pin (#657) removes
  the ones under an hour; 12 a day on work-box were idle over an hour above 200k.
- **Eligible returns** (idle over 1h, context above 200k): 46 a day across both hosts. Every Mac one
  is a Paseo agent.
- **Rewrites avoided:** $152 a day.
- **Compaction instead** (cached read of the context, 10k summary output, the smaller write on
  return): $41 a day.
- **Wasted compactions:** 33 a day on agents nobody came back to, $9 a day. 3 a day where the human
  came back between minute 54 and 60, about $1.
- **Net: about $100 a day, $3,000 a month** (5k summary: $112 a day; 20k: $81). That is about 5% of
  our ~$2,000 a day at API prices. Our real compaction summaries are 5k tokens at the median, 11k at
  p90 (25 compactions in 14 days).
- We mostly pay by subscription, so the dollars are notional. The real gain is usage-limit headroom
  of the same size.
- Not counted: after the return, every later call re-reads ~100k instead of ~460k. That is a further
  saving, and also exactly where the quality cost sits.

## Quality cost

Compaction replaces the conversation with a summary. Exact tool outputs, file contents, error text,
the human's exact wording and why an approach was rejected are gone. The agent re-reads files it
needs, which gives back some of the saving, and can retry an approach it already ruled out.

Today Claude Code compacts our agents near 970k tokens (median), about twice a day on the Mac.
This would compact about 80 times a day, mostly agents the human returns to hours later. To soften
it, Paseo sends `/compact` with instructions: keep the human's latest requests word for word, open
questions, decisions and rejected approaches, and the files touched.

Considered instead: **keep-warm**, a ping every 54 minutes instead of compacting. It loses nothing,
but each ping is a visible turn in the chat and transcript, an agent nobody returns to keeps costing
every hour, and with an 8h cap it nets about $88 a day, less than compaction. Worth revisiting if
Claude Code ever offers a cache refresh without a turn.

## Behaviour

- **Where it lives:** the daemon, next to `agent/idle-runtime-cleanup/`, sharing its idle clock and
  its blockers. Not a plugin: a plugin can't see per-request usage or hold the agent's turn lane. Not
  a heartbeat: a heartbeat fires on a fixed interval and posts a visible prompt whether or not the
  agent is idle.
- **Eligible:** a root Claude agent that isn't archived, is idle by the runtime-cleanup baseline (no
  foreground or autonomous turn, no pending permission, no queued delivery, no running background
  work or descendants), whose last request had more than 200k tokens of context on a 1h cache.
- **When:** 54 minutes after its last provider request. Once per idle period; after compacting, the
  context is small, so it doesn't qualify again.
- **How:** `/compact <instructions>` through the normal prompt path. `ClaudeAgent` already handles
  `/compact` and emits the compaction timeline item.
- **Runtime cleanup:** collection happens after 60 idle minutes, and a collected runtime resumes with
  a cold cache, so compaction has to run first. It counts as activity, so the runtime is collected an
  hour after the compaction instead.
- **Not when the human is about to use it:** skip while any connected client reports this agent
  focused, the app visible, and activity in the last 5 minutes (`client_heartbeat`). If the human
  sends a prompt during an idle compaction, Paseo cancels the compaction and runs the prompt. The
  cache is still warm at that point, so nothing is lost.
- **Failure:** leave the agent as it is; no retry in that idle period.

### How Paseo knows the context size and the TTL

- **Context size:** already tracked. `contextWindowUsedTokens` is the last request's input,
  cache-write and cache-read tokens.
- **TTL:** from the last request that wrote cache. `usage.cache_creation.ephemeral_1h_input_tokens`
  above zero means 1h. A cache read refreshes the TTL, so the deadline is the last request plus the
  TTL. If the SDK stream drops that breakdown, use `CLAUDE_CODE_PROMPT_CACHE_TTL` from the agent's
  environment.
- A 5-minute cache isn't covered: it would compact every few minutes of idling. The fix there is
  pinning 1h.

## Providers

Claude only. Codex caches automatically, with no TTL Paseo can read or set and no write premium: a
miss costs full input instead of cached input. cost.py doesn't read Codex transcripts, so there is no
data. Paseo can already compact Codex (`thread/compact/start`); revisit with data. Other providers
are out of scope.

## What the user sees

The existing compaction marker in the chat, with a new trigger `idle`: "Compacted while idle · 458k".
The context meter drops. No toast and no notification, since there is nothing to act on. The
compaction must not mark the workspace as working or unread. Clients without `idle` support show
the marker as automatic (gated per `docs/protocol-compatibility.md`).

## Defaults, no setting

On by default, fixed at 200k context, 1h TTL and 90%. No setting: nobody has named a case that needs
the other position. Two candidates, neither seen yet: an agent whose detail is too costly to lose,
and a host on API billing that wants another threshold. Add a setting when one shows up.

## Measuring

The compact prompt carries a marker cost.py can match, so it reports idle compactions as their own
write cause. After a week, compare idle-expiry rewrites above 200k with the numbers above: they
should fall by most of the eligible 46 a day, and the net should be at least $60 a day.

## Open questions

1. Does Claude Code's `/compact` request hit the warm cache? Our numbers assume it does. If it
   doesn't, every compaction costs a full rewrite and the feature loses money. Measure one before
   building the rest.
2. Does the SDK stream carry `usage.cache_creation` with the TTL split? If not, the environment
   fallback is the only TTL signal.
3. Skip agents whose status card is `done`? They are the likeliest never to come back. Our pick: no.
   The waste is about $9 a day, and done agents do get follow-ups.
4. Our system prompt is ~96k, so a 200k agent only shrinks to ~105k. Still about $0.50 saved per
   return at 200k, so our pick is to keep 200k.

## Changelog

- 2026-12-03: written from 14 days of Mac and 2 days of work-box session data.
