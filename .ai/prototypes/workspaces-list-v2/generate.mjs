// Workspaces shows where each one stands — UI atlas generator: configuration only.
//
// atlas.mjs (from the design-atlas skill, never edited here) reads the spec: its Baseline,
// Decisions, Open questions and one "### <Id> <Name>" section per view. The mockup modules
// (mockups-<area>.mjs) hold each view's name, state captions and frames,
// `(kit) => ({ A1: { name: 'Orders', states: [{ id: 's1', caption, html, notes? }] } })`, and the
// comparison rows of each open question, `Q1: [{ id: 's1', step, cells: { a, b } }]` drawn with
// kit.unmarked. No project text or HTML in this file.
//
// Run from anywhere: node .ai/prototypes/workspaces-list-v2/generate.mjs
// Never edit index.html by hand. View ids (A3), state ids (A3-s2) and question ids (Q1) are
// review anchors: append new ones, never renumber.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runAtlas } from './atlas.mjs'
import { WL_ICONS, listMockups } from './mockups-list.mjs'

const OUT = path.dirname(fileURLToPath(import.meta.url))

runAtlas({
  outDir: OUT,
  specsDir: path.resolve(OUT, '../../../docs/specs'),
  specFile: 'SPEC-018-2026-12-30-workspaces-list-easier-to-read.md',
  // = the directory name; comments.js must declare the same id.
  prototypeId: 'workspaces-list-v2',
  title: 'Workspaces shows where each one stands — UI atlas',
  // Areas whose views are drawn: each of their views needs a mockup module entry, and each entry
  // a view in the spec. The other areas show their bullets with "mockups pending".
  mockupAreas: ['A'],
  frameLabel: 'Desktop window · 1440 (phone · 390)',
  // CSS variable → frame width it must fit; the atlas sets it to scale frames to the column.
  frameScales: { '--wb-scale': 1444, '--wl-wide-scale': 1924, '--wb-phone-scale': 394 },
  icons: WL_ICONS,
  states: [listMockups],
})
