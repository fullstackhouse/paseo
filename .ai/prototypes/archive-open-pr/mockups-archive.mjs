// Mockup states for area A: Your move's Archive row on a done workspace whose PR is still open, and
// the archive confirmation with its checklist of open PRs. Primitives come from mockups-shared.mjs
// (.ip-); the dialog and checklist are .oa- at the end of screens.css. Data is fictional.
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
  const one = [B.archive(true)]
  const frame = (st, sub, buttons, prs, opts = {}) =>
    p.desktop([p.identity(), p.status(st), p.move([p.row(kit, { sub, buttons, ...opts })]), p.prs(prs)])
  // The dialog over the panel. prs: [[pr, ticked], …]; files: the uncommitted line.
  const ask = (prs, opts = {}) => p.desktop([p.identity(), p.status(ST.byHand), p.move([p.row(kit, { sub: LINE.failing, buttons: one })])], p.dialog(kit, { prs, ...opts }))

  return {
    A1: {
      name: 'Ready to archive',
      states: [
        {
          id: 's1',
          caption: 'Done by hand, PR open with failing checks',
          html: frame(ST.byHand, LINE.failing, one, [PR.failing]),
          notes: ['Archive opens the confirmation (A4), which lists the PR.'],
        },
        { id: 's2', caption: 'PR approved and green', html: frame(ST.ready, LINE.ready, one, [PR.ready]) },
        {
          id: 's4',
          caption: "PR merged elsewhere first — SPEC-014's merged row",
          html: frame(ST.merged, 'PR #318 merged', one, [PR.merged], { subMark: false }),
        },
        { id: 's7', caption: 'A draft PR', html: frame(ST.draft, LINE.draft, one, [PR.draft]) },
        { id: 's8', caption: 'Changes requested and uncommitted files', html: frame(ST.review, LINE.review, [...one, B.review], [PR.review]) },
        { id: 's9', caption: 'A stack of three open PRs', html: frame(ST.stack, LINE.stack, one, STACK) },
        {
          id: 's10',
          caption: 'Mobile workspace sheet',
          html: p.mobile([p.identity(), p.status(ST.byHand), p.move([p.row(kit, { sub: LINE.failing, buttons: one })]), p.prs([PR.failing])]),
        },
        {
          id: 's12',
          caption: 'PR ticked and confirmed — the agent closes it, then archives',
          html: p.desktop([p.identity(), p.status(ST.byHand), p.progress(), p.prs([PR.failing])]),
          notes: ['No Your move while the agent runs (SPEC-007). If it cannot close the PR, it says so in its card and does not archive.'],
        },
      ],
      unused: 's3, s5 (Q2: no Merge PR, no single Close PR); s6, s11 (Decision 4: the agent closes PRs, not the row)',
    },
    A4: {
      name: 'Archive confirmation',
      states: [
        {
          id: 's1',
          caption: 'Archive with PR #318 open — nothing ticked',
          html: ask([[PR.failing, false]]),
          notes: ['Confirming with nothing ticked archives as today; the PR stays open. Open shows the PR in the browser and keeps the dialog.'],
        },
        { id: 's2', caption: 'PR #318 ticked — the agent will close it', html: ask([[PR.failing, true]]) },
        { id: 's3', caption: 'A stack — two of three ticked', html: ask([[STACK[0], true], [STACK[1], false], [STACK[2], true]]) },
        {
          id: 's4',
          caption: 'Open PR and uncommitted files',
          html: ask([[PR.review, false]], { files: '2 uncommitted files will be permanently deleted (31 added lines)' }),
        },
        { id: 's5', caption: 'No agent in the workspace — checkboxes off', html: ask([[PR.failing, false]], { noAgent: true }) },
        {
          id: 's6',
          caption: 'Bulk archive from the sidebar',
          html: ask([[PR.failing, true]], {
            title: 'Archive 2 workspaces?',
            group: WS_NAME,
            more: { name: 'Fix cart rounding', prs: [[{ num: 402, title: 'fix(cart): round totals per line', facts: 'draft', tone: 'muted' }, false]] },
          }),
        },
        {
          id: 's7',
          caption: 'Mobile — the confirmation is a bottom sheet',
          html: p.mobileSheet([p.identity(), p.status(ST.byHand)], p.dialog(kit, { prs: [[PR.failing, true]], sheet: true })),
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
      review: btn('Review changes'),
    }
  }

  // The Archive row. sub: the facts line (marked changed); error: a line under the buttons.
  const row = (k, { sub, buttons, error, subMark = true }) => `<div class="ip-item is-lead" style="--lead: var(--app-merged)">
    <div class="ip-item-head"><span class="ip-item-icon ip-t-merged">${ic('archive')}</span><div class="ip-item-text"><div class="ip-item-title">Ready to archive</div><div class="ip-item-sub"${subMark ? k.change('changed') : ''}>${esc(sub)}</div></div></div>
    <div class="ip-actions">${buttons.join('')}</div>
    ${error ? `<p class="oa-error"${k.change('new')}>${ic('alert')}${esc(error)}</p>` : ''}
  </div>`

  // In progress while the agent closes the PRs.
  const progress = () => ip.sec('In progress', ip.irow({ icon: 'agent', name: 'Warranty badge agent', facts: [['closing PR #318, then archiving', 'run'], ['just now', 'dim']] }))

  // The archive confirmation. prs: [[pr, ticked], …]; group/more: bulk archive grouping by workspace.
  const prRow = (k, [pr, ticked], off) => `<div class="oa-pr${off ? ' is-off' : ''}">
    <span class="oa-check${ticked ? ' is-on' : ''}">${ticked ? '✓' : ''}</span>
    <span class="oa-pr-text"><span class="oa-pr-head"><span class="ip-pr">#${pr.num}</span> ${esc(pr.title)}</span><span class="oa-pr-facts ip-t-${pr.tone}">${esc(pr.facts)}</span></span>
    <button type="button" class="ip-btn is-quiet">Open</button>
  </div>`
  const dialog = (k, { prs, files, noAgent, title = `Archive "${WS_NAME}"?`, group, more, sheet }) => {
    const ticked = prs.filter(([, t]) => t).length + (more ? more.prs.filter(([, t]) => t).length : 0)
    const list = (rows) => rows.map((r) => prRow(k, r, noAgent)).join('')
    const body = group
      ? `<div class="oa-group">${esc(group)}</div>${list(prs)}<div class="oa-group">${esc(more.name)}</div>${list(more.prs)}`
      : list(prs)
    const line = noAgent
      ? 'No agent in this workspace to close them. Open them to close on GitHub.'
      : ticked > 0 ? `Your agent closes ${ticked === 1 ? 'it' : 'them'}, then archives this workspace.` : 'Tick a PR to have your agent close it first.'
    const confirm = ticked > 0 ? `Close ${ticked} PR${ticked === 1 ? '' : 's'}, then archive` : 'Archive'
    return `<div class="oa-scrim${sheet ? ' is-sheet' : ''}"><div class="oa-dialog">
    <div class="oa-dialog-title">${esc(title)}</div>
    ${files ? `<ul class="oa-reasons"><li>${esc(files)}</li></ul>` : ''}
    <div class="oa-prs"${k.change('new')}><div class="oa-prs-title">Open pull requests</div>${body}<p class="oa-prs-line">${esc(line)}</p></div>
    <div class="oa-dialog-actions"><button type="button" class="ip-btn">Cancel</button><button type="button" class="ip-btn oa-danger"${ticked ? k.change('changed') : ''}>${esc(confirm)}</button></div>
  </div></div>`
  }

  // overlay: a dialog drawn over the panel or the mobile screen.
  const desktop = (parts, overlay = '') => ip.desktop(parts).replace(/<\/div><\/div>$/, `${overlay}</div></div>`)
  const mobileSheet = (parts, overlay) => ip.mobile(parts).replace(/<\/div><\/div>$/, `${overlay}</div></div>`)
  return { identity, status: ip.status, move, prs: ip.prs, row, progress, dialog, desktop, mobile: ip.mobile, mobileSheet, B }
}
