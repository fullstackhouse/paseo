// Mockup states for area A: Your move on the Overview tab of a done workspace with leftovers, and
// the comparison rows of Q1 and Q2. Primitives come from mockups-shared.mjs (copied from
// overview-in-progress, .ip-); the confirmation dialog is .oa- at the end of screens.css.
// Data is fictional.
import { ipPieces } from './mockups-shared.mjs'

export const OA_ICONS = {
  commit: '<circle cx="12" cy="12" r="3"/><line x1="3" x2="9" y1="12" y2="12"/><line x1="15" x2="21" y1="12" y2="12"/>',
}

const WS_NAME = 'Show warranty badge on product page'
const GOAL = 'Show the warranty badge at the top of the product page. Done by hand on prod by the owner.'
const DONE = { word: 'Done', tone: 'ok', age: '4m', summary: 'You added the badge on prod by hand; PR #312 is closed unmerged and its branch deleted.' }
const MERGED = { word: 'Done', tone: 'ok', age: '12m', summary: 'PR #318 is merged. Nothing left for the agent.' }
const DIFF = '+468 −0'

export function overviewStates(kit) {
  const { esc, ic, change } = kit
  const p = pieces(kit)

  // The row as it is today, drawn only while Changes is on.
  const today = `<div class="ip-item is-lead" style="--lead: var(--app-warn)"${change('removed')}>
    <div class="ip-item-head"><span class="ip-item-icon ip-t-warn">${ic('commit')}</span><div class="ip-item-text"><div class="ip-item-title">Uncommitted changes</div><div class="ip-item-sub">Commit or discard them to archive</div></div></div>
    <div class="ip-actions"><button type="button" class="ip-btn is-primary">Review changes</button></div>
  </div>`
  // The proposed row. sub: the facts line; archive: the Archive button's label.
  const row = ({ sub = `Uncommitted changes (${DIFF}) are deleted on archive`, archive = 'Archive' } = {}) => `<div class="ip-item is-lead" style="--lead: var(--app-merged)"${change('changed')}>
    <div class="ip-item-head"><span class="ip-item-icon ip-t-merged">${ic('archive')}</span><div class="ip-item-text"><div class="ip-item-title">Ready to archive</div><div class="ip-item-sub">${esc(sub)}</div></div></div>
    <div class="ip-actions"><button type="button" class="ip-btn is-primary"${change('new')}>${esc(archive)}</button><button type="button" class="ip-btn">Review changes</button></div>
  </div>`

  return {
    A1: {
      name: 'Ready to archive',
      states: [
        {
          id: 's1',
          caption: 'Done, PR closed unmerged, leftover files in the worktree',
          html: p.desktop([p.identity(), p.status(DONE), p.move([today, row()])]),
          notes: ['Archive runs the same action as the header: the host checks the worktree and asks first.'],
        },
        {
          id: 's2',
          caption: 'Archive pressed — the existing confirmation lists what is deleted',
          html: p.desktop([p.identity(), p.status(DONE), p.move([row()])], p.dialog([`3 uncommitted files will be permanently deleted (468 added lines)`])),
          notes: ['Cancel closes the dialog and leaves the row as it was.'],
        },
        {
          id: 's3',
          caption: 'Archiving',
          html: p.desktop([p.identity(), p.status(DONE), p.move([row({ archive: 'Archiving…' })])]),
        },
        {
          id: 's4',
          caption: 'PR merged, leftover files',
          html: p.desktop([p.identity(), p.status(MERGED), p.move([row({ sub: `PR #318 merged · uncommitted changes (${DIFF}) are deleted on archive` })])]),
        },
        {
          id: 's5',
          caption: 'The host could not check the worktree',
          html: p.desktop([p.identity(), p.status(DONE), p.move([row()])], p.dialog(["Couldn't check this workspace: git status timed out"])),
        },
        {
          id: 's6',
          caption: 'Mobile workspace sheet',
          html: p.mobile([p.identity(), p.status(DONE), p.move([row()])]),
        },
      ],
    },
  }
}

export function overviewComparisons(kit) {
  const { esc, ic } = kit.unmarked
  const p = pieces(kit.unmarked)
  const ST = { ...DONE, summary: 'The badge is on prod. Two commits on this branch were never pushed.' }
  const archiveRow = (sub, primary = 'archive') => `<div class="ip-item is-lead" style="--lead: var(--app-merged)">
    <div class="ip-item-head"><span class="ip-item-icon ip-t-merged">${ic('archive')}</span><div class="ip-item-text"><div class="ip-item-title">Ready to archive</div><div class="ip-item-sub">${esc(sub)}</div></div></div>
    <div class="ip-actions">${primary === 'only'
      ? '<button type="button" class="ip-btn is-primary">Archive</button>'
      : primary === 'archive'
      ? '<button type="button" class="ip-btn is-primary">Archive</button><button type="button" class="ip-btn">Review changes</button>'
      : '<button type="button" class="ip-btn is-primary">Review changes</button><button type="button" class="ip-btn">Archive</button>'}</div>
  </div>`
  const quiet = `<p class="oa-quiet">No Your move. Archive stays in the header's git menu.</p>`
  const UNCOMMITTED = `Uncommitted changes (${DIFF}) are deleted on archive`

  return {
    Q1: [
      {
        id: 's1',
        step: 'The card says Done; the branch has 2 unpushed commits and no uncommitted files.',
        cells: {
          a: p.desktop([p.identity(), p.status(ST), quiet]),
          b: p.desktop([p.identity(), p.status(ST), p.move([archiveRow('2 commits not pushed', 'only')])]),
        },
      },
      {
        id: 's2',
        step: 'The owner archives.',
        cells: {
          a: p.desktop([p.identity(), p.status(ST), quiet]),
          b: p.desktop([p.identity(), p.status(ST), p.move([archiveRow('2 commits not pushed', 'only')])], p.dialog(['2 unpushed commits (new host warning)'])),
        },
      },
    ],
    Q2: [
      {
        id: 's1',
        step: 'The owner opens Overview on the done workspace.',
        cells: {
          a: p.desktop([p.identity(), p.status(DONE), p.move([archiveRow(UNCOMMITTED, 'archive')])]),
          b: p.desktop([p.identity(), p.status(DONE), p.move([archiveRow(UNCOMMITTED, 'review')])]),
        },
      },
    ],
  }
}

function pieces(kit) {
  const { esc } = kit
  const ip = ipPieces(kit)
  const identity = () => `<header class="ip-id"><h1 class="ip-title">${esc(WS_NAME)}</h1><p class="ip-goal">${esc(GOAL)}</p></header>`
  const move = (items) => ip.sec('Your move', `<div class="ip-move">${items.join('')}</div>`)
  const dialog = (reasons) => `<div class="oa-scrim"><div class="oa-dialog">
    <div class="oa-dialog-title">${esc(`Archive "${WS_NAME}"?`)}</div>
    <ul class="oa-reasons">${reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    <div class="oa-dialog-actions"><button type="button" class="ip-btn">Cancel</button><button type="button" class="ip-btn oa-danger">Archive</button></div>
  </div></div>`
  // overlay: a dialog drawn over the panel.
  const desktop = (parts, overlay = '') => ip.desktop(parts).replace(/<\/div><\/div>$/, `${overlay}</div></div>`)
  return { identity, status: ip.status, move, dialog, desktop, mobile: ip.mobile }
}
