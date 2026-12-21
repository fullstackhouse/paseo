// Archive from Overview when leftover changes remain — UI atlas generator: configuration only.
//
// atlas.mjs (from the design-atlas skill, never edited here) reads the spec: its Baseline,
// Decisions, Open questions and one "### <Id> <Name>" section per view. The mockup modules
// (mockups-<area>.mjs) hold each view's name, state captions and frames,
// `(kit) => ({ A1: { name: 'Orders', states: [{ id: 's1', caption, html, notes? }] } })`, and the
// comparison rows of each open question, `Q1: [{ id: 's1', step, cells: { a, b } }]` drawn with
// kit.unmarked. mockups-example.mjs shows the contract. No project text or HTML in this file.
//
// Run from anywhere: node .ai/prototypes/overview-archive-uncommitted/generate.mjs
// Never edit index.html by hand. View ids (A3), state ids (A3-s2) and question ids (Q1) are
// review anchors: append new ones, never renumber.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runAtlas } from './atlas.mjs'
import { IP_ICONS } from './mockups-shared.mjs'
import { OA_ICONS, overviewComparisons, overviewStates } from './mockups-overview.mjs'

const OUT = path.dirname(fileURLToPath(import.meta.url))

runAtlas({
  outDir: OUT,
  specsDir: path.resolve(OUT, '../../../docs/specs'),
  specFile: 'SPEC-014-2026-12-21-overview-archive-uncommitted.md',
  // = the directory name; comments.js must declare the same id.
  prototypeId: 'overview-archive-uncommitted',
  title: 'Archive from Overview when leftover changes remain — UI atlas',
  // Areas whose views are drawn: each of their views needs a mockup module entry, and each entry
  // a view in the spec. The other areas show their bullets with "mockups pending".
  mockupAreas: ['A'],
  frameLabel: 'Explorer panel · 420 (mobile sheet · 390)',
  // CSS variable → frame width it must fit; the atlas sets it to scale frames to the column.
  frameScales: { '--ip-scale': 440 },
  icons: { ...IP_ICONS, ...OA_ICONS },
  states: [overviewStates, overviewComparisons],
})
