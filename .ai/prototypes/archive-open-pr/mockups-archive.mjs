// Mockup states for area A: Your move's Archive row on a done workspace whose PR is still open, and
// the toast after an archive that leaves PRs open. Primitives come from mockups-shared.mjs (.ip-);
// the error line and the toast are .oa- at the end of screens.css. Data is fictional.
import { ipPieces } from './mockups-shared.mjs'

export const PO_ICONS = {
  commit: '<circle cx="12" cy="12" r="3"/><line x1="3" x2="9" y1="12" y2="12"/><line x1="15" x2="21" y1="12" y2="12"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
}

const WS_NAME = 'Show warranty badge on product page'
const GOAL = 'Show the warranty badge at the top of the product page.'
const PR_TITLE = 'feat(product): warranty badge'

// Status cards.
const ST = {
  byHand: { word: 'Done', tone: 'ok', age: '4m', summary: 'You added the badge on prod by hand. PR #318 is still open with failing checks.' },
  ready: { word: 'Done', tone: 'ok', age: '9m', summary: 'PR #318 is approved and green. Nothing left for the agent.' },
  draft: { word: 'Done', tone: 'ok', age: '2h', summary: 'The badge experiment is parked. PR #318 stays a draft.' },
  review: { word: 'Done', tone: 'ok', age: '20m', summary: 'Reviewer asked for a smaller badge; you chose to drop the change.' },
  stack: { word: 'Done', tone: 'ok', age: '15m', summary: 'Badge, copy and tracking PRs are up as a stack of three.' },
  merged: { word: 'Done', tone: 'ok', age: '9m', summary: 'PR #318 is merged. Nothing left for the agent.' },
}

// The branch PR in the Pull requests section, per case.
const PR = {
  failing: { num: 318, title: PR_TITLE, facts: 'checks failing', tone: 'danger' },
  ready: { num: 318, title: PR_TITLE, facts: 'checks passed · approved', tone: 'ok' },
  draft: { num: 318, title: PR_TITLE, facts: 'draft', tone: 'muted' },
  review: { num: 318, title: PR_TITLE, facts: 'changes requested', tone: 'danger' },
  merged: { num: 318, title: PR_TITLE, facts: 'merged', tone: 'merged' },
}

const STACK = [
  PR.failing,
  { num: 319, title: 'feat(product): warranty copy', facts: 'review requested', tone: 'muted' },
  { num: 320, title: 'feat(analytics): badge click event', facts: 'checks running', tone: 'run' },
]

const LINE = {
  failing: 'PR #318 open · checks failing',
  ready: 'PR #318 open · checks passed · approved',
  draft: 'PR #318 draft',
  review: 'PR #318 open · changes requested · uncommitted changes are deleted on archive',
  stack: 'PR #318 and 2 more open',
}

export function archiveStates(kit) {
  const p = pieces(kit)
  const B = p.B(kit)
  const two = [B.archive(true), B.archiveClose()]
  const frame = (st, sub, buttons, prs, opts = {}) =>
    p.desktop([p.identity(), p.status(st), p.move([p.row(kit, { sub, buttons, ...opts })]), p.prs(prs)])

  return {
    A1: {
      name: 'Ready to archive',
      states: [
        {
          id: 's1',
          caption: 'Done by hand, PR open with failing checks',
          html: frame(ST.byHand, LINE.failing, two, [PR.failing]),
          notes: ['Archive & close PRs closes the PR (branch kept, no comment), then archives.'],
        },
        { id: 's2', caption: 'PR approved and green — the same two buttons', html: frame(ST.ready, LINE.ready, two, [PR.ready]) },
        {
          id: 's4',
          caption: "PR merged elsewhere first — SPEC-014's merged row",
          html: frame(ST.merged, 'PR #318 merged', [B.archive(true)], [PR.merged], { subMark: false }),
        },
        {
          id: 's6',
          caption: 'Closing failed — nothing archived',
          html: frame(ST.byHand, LINE.failing, two, [PR.failing], { error: "Couldn't close PR #318: GitHub says the PR is locked." }),
        },
        { id: 's7', caption: 'A draft PR', html: frame(ST.draft, LINE.draft, two, [PR.draft]) },
        {
          id: 's8',
          caption: 'Changes requested and uncommitted files',
          html: frame(ST.review, LINE.review, [...two, B.review], [PR.review]),
          notes: ['Archive & close PRs asks the existing confirmation for the files before closing anything.'],
        },
        { id: 's9', caption: 'A stack — Archive & close PRs closes all three', html: frame(ST.stack, LINE.stack, two, STACK) },
        {
          id: 's10',
          caption: 'Mobile workspace sheet',
          html: p.mobile([p.identity(), p.status(ST.byHand), p.move([p.row(kit, { sub: LINE.failing, buttons: two })]), p.prs([PR.failing])]),
        },
        {
          id: 's11',
          caption: 'Archive & close PRs pressed — closing, then archiving',
          html: frame(ST.byHand, 'Closing PR #318, then archiving…', [B.archive(false, true), B.archiveClose('Closing…', true)], [PR.failing]),
        },
      ],
      unused: 's3, s5 (Q2 decided: no Merge PR and no single Close PR)',
    },
    A3: {
      name: 'PRs left open toast',
      states: [
        { id: 's1', caption: 'Archived with PR #318 open', html: p.after({ text: 'PR #318 is still open', actions: ['Close PRs', 'Open'] }) },
        { id: 's2', caption: 'A stack left open', html: p.after({ text: '3 PRs still open', actions: ['Close PRs', 'Open'] }) },
        { id: 's3', caption: 'Bulk archive from the sidebar', html: p.after({ text: '2 archived workspaces left 3 PRs open', actions: ['Close PRs'] }) },
        { id: 's4', caption: 'Close PRs pressed — done', html: p.after({ text: '3 PRs closed', actions: [] }) },
        {
          id: 's5',
          caption: 'A close failed',
          html: p.after({ text: "Couldn't close PR #319: GitHub says the PR is locked.", actions: ['Open'], error: true }),
        },
      ],
    },
  }
}

function pieces(kit) {
  const { esc, ic } = kit
  const ip = ipPieces(kit)
  const identity = () => `<header class="ip-id"><h1 class="ip-title">${esc(WS_NAME)}</h1><p class="ip-goal">${esc(GOAL)}</p></header>`
  const move = (items) => ip.sec('Your move', `<div class="ip-move">${items.join('')}</div>`)

  // Buttons, with change marks from the kit they are built with.
  const B = (k) => {
    const btn = (label, primary = false, disabled = false, mark = '') =>
      `<button type="button" class="ip-btn ${primary ? 'is-primary' : ''}"${disabled ? ' disabled style="opacity:.5"' : ''}${mark}>${esc(label)}</button>`
    return {
      archive: (primary, disabled = false) => btn('Archive', primary, disabled),
      archiveClose: (label = 'Archive & close PRs', disabled = false) => btn(label, false, disabled, k.change('new')),
      review: btn('Review changes'),
    }
  }

  // The Archive row. sub: the facts line (marked changed); error: a line under the buttons.
  const row = (k, { sub, buttons, error, subMark = true }) => `<div class="ip-item is-lead" style="--lead: var(--app-merged)">
    <div class="ip-item-head"><span class="ip-item-icon ip-t-merged">${ic('archive')}</span><div class="ip-item-text"><div class="ip-item-title">Ready to archive</div><div class="ip-item-sub"${subMark ? k.change('changed') : ''}>${esc(sub)}</div></div></div>
    <div class="ip-actions">${buttons.join('')}</div>
    ${error ? `<p class="oa-error"${k.change('new')}>${ic('alert')}${esc(error)}</p>` : ''}
  </div>`

  // After archiving: the project's next workspace with the toast. error: the toast reads as a failure.
  const after = ({ text, actions, error }) => `<div class="frame ip-frame"><div class="ip-win dark" style="position:relative;min-height:360px">
    <div class="ip-tabs"><div class="ip-tab is-on">${ic('dash')}<span>Overview</span></div></div>
    <div class="ip-ov"><header class="ip-id"><h1 class="ip-title">Fix cart rounding</h1><p class="ip-goal">The project's next workspace opens after an archive.</p></header></div>
    <div class="oa-toast${error ? ' is-error' : ''}"><span>${esc(text)}</span>${actions.map((a) => `<button type="button" class="ip-btn is-quiet">${esc(a)}</button>`).join('')}</div>
  </div></div>`

  const desktop = (parts) => ip.desktop(parts)
  return { identity, status: ip.status, move, prs: ip.prs, row, after, desktop, mobile: ip.mobile, B }
}
