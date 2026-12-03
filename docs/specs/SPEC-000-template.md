# SPEC-000: {{Title}}

<!-- Copy to SPEC-{NNN}-{YYYY-MM-DD}-{kebab-title}.md. Allocate {NNN} from the index in
     docs/specs/README.md and add your row there IN THE SAME COMMIT. -->

**Status**: Draft
**Owner**: {{name}} · **Date**: {{YYYY-MM-DD}} · **Upstreamable**: {{yes / no, and why}}

<!-- Status stays on its own line, `**Status**: <value>`, so a grep finds it. -->

## TLDR

{{2–4 sentences: what is being built and why. Readable without the rest of the doc.}}

## Problem Statement

{{What hurts today, for whom, and what happens if we do nothing.}}

## User Stories

{{Persona → goal → outcome, top scenarios ranked, each with acceptance criteria covering the empty, offline and error states. "None" is valid for changes with no user-facing behaviour.}}

## Proposed Solution

{{The approach, at the level of "a colleague could challenge it". Alternatives considered and why they lost.}}

## Design

{{If the change touches a screen: the UI map and cards as companion files (`SPEC-{NNN}-…-ui-map.md`, `SPEC-{NNN}-…-ui-<area>.md`) and the atlas generated from them in `.ai/prototypes/<slug>/` (`/fsh-internal:design-atlas`). "None" is valid.}}

## How It Works

{Required when the change spans app, server and CLI or another host, or adds a background job, retry or lifecycle; otherwise "None". Mermaid, at most 3 diagrams: a `flowchart` component map, a `sequenceDiagram` of the main path with failures in `alt` blocks, a `stateDiagram-v2` for a lifecycle. Label arrows with the real RPC, message or event.}

## Protocol and API Contracts

{{New/changed daemon messages, RPCs, MCP tools, CLI commands, plugin APIs — request/response shapes, and how older clients and hosts behave. "None" is a valid answer.}}

## Implementation Approach

{{Ordered steps or phases; what ships first; test strategy.}}

## Key Design Decisions

{{Numbered list. Each: the decision, the alternatives, and why. These outlive the code.}}

## Open Questions

{{What is deliberately unresolved and who/what resolves it.}}

## Changelog

<!-- Record, not state: rows are closed once dated — append, never rewrite. -->

| Date           | Change        |
| -------------- | ------------- |
| {{YYYY-MM-DD}} | Initial draft |
