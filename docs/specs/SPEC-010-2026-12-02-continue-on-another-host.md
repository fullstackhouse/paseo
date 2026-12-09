# Continue on another host

Status: spec only; not built. Upstreamable: nothing here is FSH-specific. UI: [map](./SPEC-010-2026-12-02-continue-on-another-host-ui-map.md), [cards](./SPEC-010-2026-12-02-continue-on-another-host-ui-continue.md), atlas `.ai/prototypes/continue-on-another-host/`.

## Context

**Persona:** anyone whose Paseo app connects to more than one host: a laptop and a desktop, a dev box and a cloud
VM, a locked-down work box and a personal Mac.

**Problem:** work sometimes has to move to another host: it needs a browser on the laptop, a GPU on the desktop, a
login only one machine has. Today you copy the context by hand and start a new agent there. The other way, saving
one host on another so its agents can start agents there (`docs/connected-hosts.md`), gives the first host
daemon-wide authority on the second (`workspace.write` runs code there; `docs/permissions.md`). That's fine for hosts
you trust equally and wrong for a sandboxed box.

**Top scenarios, ranked**

1. Continue an agent's work on another of your hosts: same conversation context, a project there, one confirm.
2. An agent on host A proposes the move; you approve it from your phone without A ever reaching B.
3. Read and edit what the new agent gets before it starts.

## The rule that makes it safe for everybody

The **app** starts the agent on the destination, over the connection it already has, after you confirm. Hosts never
talk to each other. No setup: any app with two or more hosts gets the feature, and no host gains authority over
another. Every start is the same act as typing a prompt into a new agent on that host yourself.

```mermaid
sequenceDiagram
  participant A as Host A (source)
  participant App as Paseo app
  participant B as Host B (destination)
  App->>A: agent.fork_context.request (or the agent's suggested briefing)
  A-->>App: chat history as text
  App->>App: you pick host, project, agent; read and edit; confirm
  App->>B: create workspace + agent with that context
  B-->>App: agent
```

## Stage 1: Fork on another host

Fork already has two targets: **Fork in a new tab** and **Fork in a new workspace** (`components/assistant-fork-menu.tsx`,
`hooks/use-fork-agent.ts`). Add **Move to another host…**, shown when the app has two or more hosts. Forking to another
host goes through **Fork in a new workspace** and stays on that screen: picking another host there matches the project
by git remote, re-picks the agent with the sheet's `pickAgent`, and reads the history's images from the source host on
submit (`continue-on-host/fork-host.ts`). A separate "Fork on another host…" entry shipped first and was dropped,
because it duplicated the host picker; opening the sheet from that picker was dropped next, because the sheet lacks the
screen's branch, prompt and attachment options.

```
Fork (turn footer)
  Fork in a new tab
  Fork in a new workspace  → any host, on the new-workspace screen
  Move to another host…    → the same sheet; the source workspace is archived after the start
```

The fork context is already plain text (`chat_history` text attachment), so it travels to any host. Images from the
history (`fork` attaches up to 10) are read from host A by the app and attached as image data, not as paths on A.

## The sheet: Continue on another host

Shared by Fork and by agent suggestions (stage 2).

```
┌ Continue on another host ────────────────┐
│ Host      [ MacBook ▾ ]   ● online        │
│ Project   [ casteo ▾ ]                    │
│ Where     (•) New worktree  ( ) Main      │
│ Agent     [ Claude · Opus ▾ ]             │
│ From work-box                             │
│ ┌───────────────────────────────────────┐ │
│ │ chat history / prompt (full, editable)│ │
│ └───────────────────────────────────────┘ │
│              [ Cancel ]  [ Start agent ]  │
└──────────────────────────────────────────┘
```

- **Host:** every connected host except the source (the source keeps the existing Fork targets). Offline hosts are
  listed, disabled. Remembered: the last host picked from each source host is preselected.
- **Project:** the destination's projects; preselected when one has the same remote URL as the source workspace's
  project. A host without projects shows "Add a project on <host> first".
- **Where:** a new worktree workspace (default) or the project's main checkout.
- **Agent:** the source agent's provider and model when the destination has them, else the destination's default.
  Mode comes from the destination's defaults, never from the source, so a host can't hand another a
  bypass-permissions agent.
- **Context:** what the new agent gets, headed with the source host's name, so you know whose words these are. You
  can edit it. The agent gets exactly what the box shows.

On **Start agent** the app creates the workspace and agent on the destination with a request id derived from the
source (host, agent, and fork boundary or suggestion id), so retrying after a dropped connection can't start two. It then
opens the new agent. Failure keeps the sheet open with the error; an unknown outcome offers **Check again** with the
same id.

Nothing is reported to the source agent in stage 1. After a Fork the source keeps going. After a **Move** (sheet title
"Move to another host", button **Move agent**) the app archives the source workspace on the source host once the new
agent has started, or only the source agent when it has no workspace. The archive goes through the app's own
connection to the source, like the sidebar's Archive, with its Undo toast. It runs without the uncommitted-work confirm,
so the sheet warns about that before you start. Move is for work that has finished on the source; Fork is for when
both hosts keep working, say the backend on A while B runs browser QA.

## Stage 2: agents suggest the move

Every daemon's agent MCP gains `suggest_continue_on_host`:

```ts
suggest_continue_on_host({
  prompt: string;   // the full briefing the new agent gets (cap 20,000 characters)
  hints?: { host?: string; project?: string; provider?: string };  // preselect only
}) → { suggestionId: string }
```

- The tool returns at once. It shows a card in the agent's chat: the first lines of the briefing and
  **Continue on another host**, which opens the sheet with the briefing as context. The card stays until you start or
  dismiss it, and it counts as waiting on you in the workspace's attention.
- On start, the app tells the source daemon the result (`agent.continue_on_host.result.request` with the suggestion
  id, destination host label and agent id). The daemon sends it to the agent as a message: "Started on MacBook:
  agent …". Dismissing sends "Not moved". The source daemon learns a label and an id, never a route or credential.
- The briefing must carry the task itself. The tool refuses a prompt under 200 characters that only names an
  `ssh`/`curl` fetch: you'd confirm one line while the real task arrives unread.
- The Paseo skill and agent instructions get one line: work that must run on another machine →
  `suggest_continue_on_host` with the whole briefing.

**Hosts that can already reach each other.** When A has B saved as a connected host, A's agents already start agents on B
with `create_agent` and `serverId` (`docs/connected-hosts.md`), with no card and no confirm. You chose that when you
saved B on A. The suggestion is for the other case, A with no route to B. The agent instruction says which: call
`list_hosts`; if the destination is there, delegate; otherwise `suggest_continue_on_host`. The sheet still lists
every host the app connects to, including ones A could reach, so you can always pick.

Plugins need nothing new: a plugin that wants this tells its agent to call the tool.

## Compatibility

- Stage 1 is app-only: existing RPCs (`agent.fork_context.request`, workspace and agent create) on both hosts. Fork
  context needs `agentForkContext` on the source, as Fork does today.
- Stage 2 adds a timeline item for the suggestion card and the result RPC, gated on
  `server_info.features.continueOnHost`. Older apps don't show the card; the tool says so in its result when no
  connected client supports it, so the agent falls back to telling you in chat.

## Out of scope

- Moving files or git state. The new agent works in its own checkout of the project on the destination; uncommitted
  work on A stays on A. Push a branch first if the work needs it.
- Moving the agent itself (its provider session). This starts a new agent with the context as text.
- Starting without your confirmation.
- Host-to-host grants (scoped `workspace.write`): the daemon-side alternative, for hosts that should push to each
  other unattended.

## Verification

- Unit: target list (hidden with one host), project preselection by remote URL, agent preselection fallback, mode
  never copied, request id derivation.
- App e2e: two isolated daemons connected to one app; fork on A → Another host → B; one agent on B with the history
  text; retry with the same id creates nothing new. An agent on A calls `suggest_continue_on_host`; the card starts
  an agent on B and A's agent gets the "Started on" message; dismiss sends "Not moved".
- Manual: phone with a work box and a laptop; fork from the phone, open the agent on the laptop.
