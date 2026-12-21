// Mockup states for area A: Your move's Archive row and the archive confirmation on a done workspace
// whose PR is still open, plus the comparison rows of Q1–Q3. Primitives come from mockups-shared.mjs
// (.ip-); the confirmation dialog and the error line are .oa- at the end of screens.css.
// Data is fictional.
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
  merged: { word: 'Done', tone: 'ok', age: '9m', summary: 'PR #318 is approved and green. Nothing left for the agent.' },
}

// The branch PR in the Pull requests section, per case.
const PR = {
  failing: { num: 318, title: PR_TITLE, facts: 'checks failing', tone: 'danger' },
  ready: { num: 318, title: PR_TITLE, facts: 'checks passed · approved', tone: 'ok' },
  draft: { num: 318, title: PR_TITLE, facts: 'draft', tone: 'muted' },
  review: { num: 318, title: PR_TITLE, facts: 'changes requested', tone: 'danger' },
  merged: { num: 318, title: PR_TITLE, facts: 'merged', tone: 'merged' },
  closed: { num: 318, title: PR_TITLE, facts: 'closed', tone: 'muted' },
}

export function archiveStates(kit) {
  const p = pieces(kit)
  const LINE = {
    failing: 'PR #318 open · checks failing · stays open after archive',
    ready: 'PR #318 open · checks passed · approved · stays open after archive',
    draft: 'PR #318 draft · stays open after archive',
    review: 'PR #318 open · changes requested · stays open after archive · uncommitted changes are deleted on archive',
    stack: 'PR #318 and 2 more open · stay open after archive',
  }
  const B = p.B(kit)

  return {
    A1: {
      name: 'Ready to archive',
      states: [
        {
          id: 's1',
          caption: 'Done by hand, PR open with failing checks',
          html: p.desktop([p.identity(), p.status(ST.byHand), p.move([p.row(kit, { sub: LINE.failing, buttons: [B.archive(true), B.close] })]), p.prs([PR.failing])]),
          notes: ['Archive is filled: there is no Merge PR to offer. Close PR keeps the branch; GitHub can reopen the PR.'],
        },
        {
          id: 's2',
          caption: 'PR approved and green — Merge PR leads',
          html: p.desktop([p.identity(), p.status(ST.ready), p.move([p.row(kit, { sub: LINE.ready, buttons: [B.merge(true), B.close, B.archive(false)] })]), p.prs([PR.ready])]),
          notes: ['Merge PR is the header\'s merge action, with the repo\'s merge method; it shows only where the header enables it.'],
        },
        {
          id: 's3',
          caption: 'Merge PR pressed — merging',
          html: p.desktop([p.identity(), p.status(ST.ready), p.move([p.row(kit, { sub: 'Merging PR #318…', buttons: [B.merge(true, 'Merging…', true), B.close_off, B.archive(false, true)] })]), p.prs([PR.ready])]),
        },
        {
          id: 's4',
          caption: 'Merged — the row is SPEC-014\'s merged row',
          html: p.desktop([p.identity(), p.status(ST.merged), p.move([p.row(kit, { sub: 'PR #318 merged', buttons: [B.archive(true)], subMark: false })]), p.prs([PR.merged])]),
        },
        {
          id: 's5',
          caption: 'Close PR pressed — closed, branch kept',
          html: p.desktop([p.identity(), p.status(ST.byHand), p.move([p.row(kit, { sub: 'PR #318 closed, branch kept', buttons: [B.archive(true)] })]), p.prs([PR.closed])]),
          notes: ['While closing, the line reads "Closing PR #318…" and the buttons are disabled.'],
        },
        {
          id: 's6',
          caption: 'Closing failed',
          html: p.desktop([p.identity(), p.status(ST.byHand), p.move([p.row(kit, { sub: LINE.failing, buttons: [B.archive(true), B.close], error: "Couldn't close PR #318: GitHub says the PR is locked." })]), p.prs([PR.failing])]),
        },
        {
          id: 's7',
          caption: 'A draft PR — no Merge PR',
          html: p.desktop([p.identity(), p.status(ST.draft), p.move([p.row(kit, { sub: LINE.draft, buttons: [B.archive(true), B.close] })]), p.prs([PR.draft])]),
        },
        {
          id: 's8',
          caption: 'Changes requested and uncommitted files',
          html: p.desktop([p.identity(), p.status(ST.review), p.move([p.row(kit, { sub: LINE.review, buttons: [B.archive(true), B.close, B.review] })]), p.prs([PR.review])]),
          notes: ['No Merge PR: uncommitted files block it, as in the header.'],
        },
        {
          id: 's9',
          caption: 'A stack — Merge and Close act on the branch PR only',
          html: p.desktop([p.identity(), p.status(ST.stack), p.move([p.row(kit, { sub: LINE.stack, buttons: [B.archive(true), B.close] })]), p.prs([
            PR.failing,
            { num: 319, title: 'feat(product): warranty copy', facts: 'review requested', tone: 'muted' },
            { num: 320, title: 'feat(analytics): badge click event', facts: 'checks running', tone: 'run' },
          ])]),
          notes: ['Close PR closes #318. #319 and #320 open from Pull requests.'],
        },
        {
          id: 's10',
          caption: 'Mobile workspace sheet',
          html: p.mobile([p.identity(), p.status(ST.byHand), p.move([p.row(kit, { sub: LINE.failing, buttons: [B.archive(true), B.close] })]), p.prs([PR.failing])]),
        },
      ],
    },
    A2: {
      name: 'Archive confirmation',
      states: [
        {
          id: 's1',
          caption: 'Archive from the header — an open PR alone now asks',
          html: p.desktop([p.identity(), p.status(ST.byHand), p.prs([PR.failing])], p.dialog(kit, { reasons: [['PR #318 stays open on GitHub (checks failing)', 'new']] })),
          notes: ['Before, the dialog showed only when something would be deleted; Archive went straight through.'],
        },
        {
          id: 's2',
          caption: 'An open PR and uncommitted files',
          html: p.desktop([p.identity(), p.status(ST.review), p.prs([PR.review])], p.dialog(kit, { reasons: [['2 uncommitted files will be permanently deleted (31 added lines)'], ['PR #318 stays open on GitHub (changes requested)', 'new']] })),
        },
        {
          id: 's3',
          caption: 'Bulk archive from the sidebar',
          html: p.desktop([p.identity(), p.status(ST.byHand), p.prs([PR.failing])], p.dialog(kit, { title: 'Archive 3 workspaces?', reasons: [[`${WS_NAME}: PR #318 stays open on GitHub`, 'new'], ['Fix cart rounding: 1 uncommitted file will be permanently deleted (4 added lines)']] })),
        },
      ],
    },

    // ── Comparison rows ─────────────────────────────────────────────────
    Q1: q1(p, kit.unmarked, LINE),
    Q2: q2(p, kit.unmarked, LINE),
    Q3: q3(p, kit.unmarked, LINE),
  }

}

// Q1: which PR states get a line and a move.
function q1(p, k, LINE) {
  const B = p.B(k)
  const silent = (st, pr) => p.desktop([p.identity(), p.status(st), p.move([p.row(k, { sub: 'In sync with origin', buttons: [B.archive(true)] })]), p.prs([pr])])
  const ready = p.desktop([p.identity(), p.status(ST.ready), p.move([p.row(k, { sub: LINE.ready, buttons: [B.merge(true), B.close, B.archive(false)] })]), p.prs([PR.ready])])
  const readyB = p.desktop([p.identity(), p.status(ST.ready), p.move([p.row(k, { sub: LINE.ready, buttons: [B.merge(true), B.archive(false)] })]), p.prs([PR.ready])])
  const red = p.desktop([p.identity(), p.status(ST.byHand), p.move([p.row(k, { sub: LINE.failing, buttons: [B.archive(true), B.close] })]), p.prs([PR.failing])])
  const draft = p.desktop([p.identity(), p.status(ST.draft), p.move([p.row(k, { sub: LINE.draft, buttons: [B.archive(true), B.close] })]), p.prs([PR.draft])])
  return [
    { id: 's1', step: 'PR #318 is approved and green.', cells: { a: ready, b: readyB, c: silent(ST.ready, PR.ready) } },
    { id: 's2', step: 'PR #318 has failing checks: the owner made the change by hand.', cells: { a: red, b: silent(ST.byHand, PR.failing), c: red } },
    { id: 's3', step: 'PR #318 is a draft nobody will finish.', cells: { a: draft, b: silent(ST.draft, PR.draft), c: draft } },
  ]
}

// Q2: the moves Your move offers.
function q2(p, k, LINE) {
  const B = p.B(k)
  const frame = (st, pr, sub, buttons) => p.desktop([p.identity(), p.status(st), p.move([p.row(k, { sub, buttons })]), p.prs([pr])])
  return [
    {
      id: 's1',
      step: 'PR #318 is approved and green.',
      cells: {
        a: frame(ST.ready, PR.ready, LINE.ready, [B.merge(true), B.close, B.archive(false)]),
        b: frame(ST.ready, PR.ready, LINE.ready, [B.merge(true), B.archive(false)]),
        c: frame(ST.ready, PR.ready, LINE.ready, [B.btn('Ask agent to deliver', true), B.archive(false)]),
      },
    },
    {
      id: 's2',
      step: 'PR #318 has failing checks: the owner made the change by hand.',
      cells: {
        a: frame(ST.byHand, PR.failing, LINE.failing, [B.archive(true), B.close]),
        b: frame(ST.byHand, PR.failing, LINE.failing, [B.archive(true)]),
        c: frame(ST.byHand, PR.failing, LINE.failing, [B.btn('Ask agent to close', true), B.archive(false)]),
      },
    },
  ]
}

// Q3: where the open PR is said.
function q3(p, k, LINE) {
  const B = p.B(k)
  const today = 'In sync with origin'
  const panel = (sub, buttons, overlay = '') => p.desktop([p.identity(), p.status(ST.byHand), p.move([p.row(k, { sub, buttons })]), p.prs([PR.failing])], overlay)
  const header = (overlay = '') => p.desktop([p.identity(), p.status(ST.byHand), p.prs([PR.failing])], overlay)
  const ask = p.dialog(k, { reasons: [['PR #318 stays open on GitHub (checks failing)']] })
  const gone = (toast) => p.after(toast)
  return [
    {
      id: 's1',
      step: 'The owner opens Overview.',
      cells: {
        a: panel(LINE.failing, [B.archive(true), B.close]),
        b: panel(LINE.failing, [B.archive(true), B.close]),
        c: panel(today, [B.archive(true)]),
      },
    },
    {
      id: 's2',
      step: 'The owner presses Archive (in Your move, the header or the sidebar).',
      cells: { a: header(ask), b: header(), c: header() },
    },
    {
      id: 's3',
      step: 'The workspace is archived.',
      cells: { a: gone(''), b: gone(''), c: gone('PR #318 is still open') },
    },
  ]
}

function pieces(kit) {
  const { esc, ic } = kit
  const ip = ipPieces(kit)
  const identity = () => `<header class="ip-id"><h1 class="ip-title">${esc(WS_NAME)}</h1><p class="ip-goal">${esc(GOAL)}</p></header>`
  const move = (items) => ip.sec('Your move', `<div class="ip-move">${items.join('')}</div>`)
  const prs = (rows) => ip.prs(rows)

  // Buttons, with change marks from the kit they are built with.
  const B = (k) => {
    const btn = (label, primary = false, disabled = false, mark = '') => `<button type="button" class="ip-btn ${primary ? 'is-primary' : ''}"${disabled ? ' disabled style="opacity:.5"' : ''}${mark}>${esc(label)}</button>`
    return {
      btn,
      archive: (primary, disabled = false) => btn('Archive', primary, disabled),
      merge: (primary, label = 'Merge PR', disabled = false) => btn(label, primary, disabled, k.change('new')),
      close: btn('Close PR', false, false, k.change('new')),
      close_off: btn('Close PR', false, true, k.change('new')),
      review: btn('Review changes'),
    }
  }

  // The Archive row. sub: the facts line (marked changed); error: a line under the buttons.
  const row = (k, { sub, buttons, error, subMark = true }) => `<div class="ip-item is-lead" style="--lead: var(--app-merged)">
    <div class="ip-item-head"><span class="ip-item-icon ip-t-merged">${ic('archive')}</span><div class="ip-item-text"><div class="ip-item-title">Ready to archive</div><div class="ip-item-sub"${subMark ? k.change('changed') : ''}>${esc(sub)}</div></div></div>
    <div class="ip-actions">${buttons.join('')}</div>
    ${error ? `<p class="oa-error"${k.change('new')}>${ic('alert')}${esc(error)}</p>` : ''}
  </div>`

  // reasons: [[text, mark?], …]; mark 'new' outlines the line on a Changed view.
  const dialog = (k, { title = `Archive "${WS_NAME}"?`, reasons }) => `<div class="oa-scrim"><div class="oa-dialog">
    <div class="oa-dialog-title">${esc(title)}</div>
    <ul class="oa-reasons">${reasons.map(([r, mark]) => `<li${mark ? k.change(mark) : ''}>${esc(r)}</li>`).join('')}</ul>
    <div class="oa-dialog-actions"><button type="button" class="ip-btn">Cancel</button><button type="button" class="ip-btn oa-danger">Archive</button></div>
  </div></div>`

  // After archiving: the project's next workspace, with an optional toast.
  const after = (toast) => `<div class="frame ip-frame"><div class="ip-win dark" style="position:relative">
    <div class="ip-tabs"><div class="ip-tab is-on">${ic('dash')}<span>Overview</span></div></div>
    <div class="ip-ov"><header class="ip-id"><h1 class="ip-title">Fix cart rounding</h1><p class="ip-goal">The project's next workspace opens after an archive.</p></header></div>
    ${toast ? `<div class="oa-toast"><span>${esc(toast)}</span><button type="button" class="ip-btn is-quiet">Close PR</button><button type="button" class="ip-btn is-quiet">Open</button></div>` : ''}
  </div></div>`

  const desktop = (parts, overlay = '') => ip.desktop(parts).replace(/<\/div><\/div>$/, `${overlay}</div></div>`)
  return { identity, status: ip.status, move, prs, row, dialog, after, desktop, mobile: ip.mobile, B }
}
