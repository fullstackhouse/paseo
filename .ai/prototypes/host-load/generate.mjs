// Spec: host load — UI atlas generator: configuration only.
//
// atlas.mjs (from the design-atlas skill, never edited here) reads the text from the markdown:
// the view list and flow from the UI map, the cards from one file per area. This file only
// says which files to read and which mockup modules draw the states. One module per area
// (mockups-<area>.mjs), each exporting `(kit) => ({ A1: [{ id: 's1', caption, html, notes? }] })`;
// mockups-example.mjs shows the contract. Views draw the proposal only; each open question in the
// map gets a comparison page, filled by `(kit) => ({ Q1: [{ id: 's1', cells: { a, b } }] })`
// drawn with kit.unmarked (exampleComparisons). Config hooks get `ctx.md` to render markdown:
// no project text or HTML in this file.
//
// Run from anywhere: node .ai/prototypes/host-load/generate.mjs
// Never edit index.html by hand. View ids (A3) and state ids (A3-s2) are review anchors:
// append new ones, never renumber.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runAtlas } from './atlas.mjs'
import { HL_ICONS } from './mockups-shared.mjs'
import { loadStates } from './mockups-load.mjs'
// import { EXAMPLE_ICONS, exampleComparisons, exampleStates } from './mockups-example.mjs'

const OUT = path.dirname(fileURLToPath(import.meta.url))

runAtlas({
  outDir: OUT,
  specsDir: path.resolve(OUT, '../../../docs/specs'),
  // = the directory name; comments.js must declare the same id.
  prototypeId: 'host-load',
  title: 'Spec: host load — UI atlas',
  mapFile: 'SPEC-009-2026-12-02-host-load-ui-map.md',
  // Stage 2: one entry per cards file, in the order the atlas shows them. `mockups: false`
  // renders the cards with "mockups pending"; `overview: true` (one file at most) puts that
  // file's area-wide rules and decisions on the overview page instead of an area page.
  areaFiles: [
    { file: 'SPEC-009-2026-12-02-host-load-ui-load.md', areas: ['L', 'E'], title: 'Host load', mockups: true },
  ],
  // Stage 3: areas whose every card needs states (and every state a card).
  mockupAreas: ['L', 'E'],
  frameLabel: 'Desktop window · 1200',
  // CSS variable → frame width it must fit; the atlas sets it to scale frames to the column.
  frameScales: { '--hl-scale': 1204 },
  icons: HL_ICONS,
  states: [loadStates],
})
