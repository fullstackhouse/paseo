# Continue on another host

Status: spec only; not built. Upstreamable: nothing here is FSH-specific.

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
2. An agent (or a plugin) on host A proposes the move; you approve it from your phone without A ever reaching B.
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
  App->>A: agent.fork_context.request (or a plugin's prompt)
  A-->>App: chat history as text
  App->>App: you pick host, project, agent; read and edit; confirm
  App->>B: create workspace + agent with that context
  B-->>App: agent
```

## Stage 1: Fork → Another host

Fork already has two targets: **New tab** and **New workspace** (`components/assistant-fork-menu.tsx`,
`hooks/use-fork-agent.ts`). Add a third, **Another host…**, shown when the app has two or more hosts.

```
Fork from here
  New tab
  New workspace
  Another host…    → Continue on another host sheet
```

The fork context is already plain text (`chat_history` text attachment), so it travels to any host. Images from the
history (`fork` attaches up to 10) are read from host A by the app and attached as image data, not as paths on A.

## The sheet: Continue on another host

Shared by Fork and by plugins (stage 2).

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
source (host, agent, boundary or plugin request id), so retrying after a dropped connection can't start two. It then
opens the new agent. Failure keeps the sheet open with the error; an unknown outcome offers **Check again** with the
same id.

Nothing is reported to the source agent in stage 1: you forked, the source keeps going.

## Stage 2: plugins open the sheet

`@getpaseo/plugin/client` gains:

```ts
openContinueOnHost(input: {
  sourceServerId: string;      // where the request came from; shown as "From <host>"
  prompt: string;              // the context the new agent gets
  hints?: { host?: string; project?: string; provider?: string };  // preselect only
  requestId: string;           // idempotency across retries
}): Promise<{ started: false } | { started: true; serverId: string; agentId: string; workspaceId: string }>;
```

It opens the same sheet. Hints only preselect; you can change everything. The plugin gets the result to report back
on its own host. Undefined on apps older than the export.

paseo-asks uses it for a `handoff` action (fullstackhouse/paseo-asks#125): an agent on a host that can't reach your
other hosts writes the briefing into the action; the button opens this sheet; the result goes back to the agent as
"Started on MacBook: agent …".

## Stage 3 (open question): agents ask without a plugin

An MCP tool `suggest_continue_on_host({ prompt, hints })` on every daemon would show a card in the agent's chat with
**Continue on another host**, opening the same sheet. That makes scenario 2 work with no plugin. It needs a new
timeline item and protocol support (`server_info.features.continueOnHost`). Recommendation: build stages 1 and 2
first; add this if people without the asks plugin ask for it.

## Compatibility

- App-only in stages 1 and 2: it uses existing RPCs (`agent.fork_context.request`, workspace and agent create) on
  both hosts. Fork context needs `agentForkContext` on the source, as Fork does today.
- No protocol change until stage 3.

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
  text; retry with the same id creates nothing new.
- Manual: phone with a work box and a laptop; fork from the phone, open the agent on the laptop.
