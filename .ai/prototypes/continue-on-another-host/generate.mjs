// Spec: continue on another host — UI atlas generator: configuration only.
//
// atlas.mjs (from the design-atlas skill, never edited here) reads the text from the markdown:
// the view list and flow from the UI map, the cards from the cards file. This file only says which
// files to read and which mockup modules draw the states and the open questions' comparison rows.
//
// Run from anywhere: node .ai/prototypes/continue-on-another-host/generate.mjs
// Never edit index.html by hand. View ids (C1) and state ids (C1-s2) are review anchors:
// append new ones, never renumber.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runAtlas } from './atlas.mjs'
import { CO_ICONS } from './mockups-shared.mjs'
import { continueStates } from './mockups-continue.mjs'

const OUT = path.dirname(fileURLToPath(import.meta.url))

runAtlas({
  outDir: OUT,
  specsDir: path.resolve(OUT, '../../../docs/specs'),
  // = the directory name; comments.js must declare the same id.
  prototypeId: 'continue-on-another-host',
  title: 'Spec: continue on another host — UI atlas',
  mapFile: 'SPEC-010-2026-12-02-continue-on-another-host-ui-map.md',
  areaFiles: [
    { file: 'SPEC-010-2026-12-02-continue-on-another-host-ui-continue.md', areas: ['C', 'E'], title: 'Continue on another host', mockups: true },
  ],
  mockupAreas: ['C', 'E'],
  frameLabel: 'Phone · 390',
  frameScales: { '--co-scale': 394 },
  icons: CO_ICONS,
  states: [continueStates],
})
