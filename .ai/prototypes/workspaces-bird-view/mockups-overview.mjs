// Mockup states for area B (One workspace): B1 Overview, B2 Status pill. Both Changed.
// Overview's anatomy follows the overview-in-progress atlas (packages/app overview-panel); the plan and
// the timeline are the Workspaces screen's own renderers, so the two can't drift. Data: ./fixtures.mjs.
import { DETAIL, WORKSPACES } from './fixtures.mjs'
import { pieces } from './mockups-workspaces.mjs'

export function overviewMockups(kit) {
  const { ic, esc, change } = kit
  const p = pieces(kit)
  const w = DETAIL.w
  const plain = WORKSPACES.find((x) => !x.total && !x.openEnded && !x.noCard)
  const silent = WORKSPACES.find((x) => x.noCard)
  const chev = (i = 'chevron-right') => `<span class="wo-chev">${ic(i)}</span>`

  // ── Overview, top to bottom ────────────────────────────────────────
  const TONE = { needs: ['warn', 'Waiting on you'], moving: ['ok', 'Working'] }
  const head = (x) => `<header class="wo-id"><b>${esc(x.name)}</b>${x.goal ? `<span>${esc(x.goal)}</span>` : `<span>${esc(x.project)}</span>`}</header>`
  const status = (x, { age = '3m', summary = DETAIL.summary, stale = '', open = false, chat = '', planned = true } = {}) => {
    const [tone, word] = TONE[x.group] || TONE.moving
    return `<section class="wo-card"><div class="wo-state is-${tone}"><i></i>${word}<small>· updated ${age} ago</small><span class="wo-re"${change('new')}>${ic('refresh')}</span></div>
      ${chat ? `<div class="wo-chat"${change('new')}>${esc(chat)}</div>` : ''}
      <p class="${stale ? 'is-stale' : ''}">${esc(summary)}</p>${stale ? `<div class="wo-stale">${esc(stale)}</div>` : ''}
      ${planned ? `<div class="wo-plan"${change('new')}>${p.plan(x, 1, { move: false, brief: open })}</div>` : ''}
      <div class="wo-more"${change('new')}>From start to finish${chev(open ? 'chevron-down' : 'chevron-right')}</div>
      ${open ? `<div class="wo-tl"${change('new')}>${p.timeline(DETAIL)}<div class="wo-more">All ${DETAIL.updates} updates${chev()}</div></div>` : ''}</section>`
  }
  const none = `<section class="wo-card"${change('new')}><p class="is-stale">This agent hasn’t said what it is doing.</p><span class="wb-btn wb-sm">Ask for status</span></section>`
  const sec = (t, body) => `<section class="wo-sec"><h4>${t}</h4>${body}</section>`
  const move = sec('Your move', `<div class="wo-move"><div>${ic('hand')}<b>${esc(DETAIL.asks[0])}</b></div><div class="wo-btns">${DETAIL.buttons.map((b, i) => `<span class="wb-btn${i ? '' : ' is-primary'}">${esc(b)}</span>`).join('')}</div></div>`)
  const running = (rows) => sec('In progress', rows.map(([a, b]) => `<div class="wo-row"><span>${esc(a)}</span><small>${esc(b)}</small>${chev()}</div>`).join(''))
  const prs = sec('Pull requests', DETAIL.prs.map(([n, t, s]) => `<div class="wo-row"><small>#${n}</small><span>${esc(t)}</span><small class="is-merged">${esc(s)}</small>${chev()}</div>`).join(''))
  const body = (...parts) => `<div class="wo-ov">${parts.join('')}</div>`
  const full = (o) => body(head(w), status(w, o), move, prs)

  // ── where it sits ──────────────────────────────────────────────────
  const tabs = `<div class="wo-tabs"><span class="is-on">Overview</span><span>Status</span><span>Asks</span></div>`
  const pane = (inner) => `<div class="frame wb-frame"><div class="wb-win wo-pane dark">${tabs}${inner}</div></div>`
  const ICON = { needs: 'hand', moving: 'loader', waiting: 'pause', done: 'check', none: 'gauge' }
  const pill = (kind, label, { on = false, mark = '' } = {}) => `<span class="wo-pill is-${kind}${on ? ' is-on' : ''}"${mark}>${ic(ICON[kind])}${esc(label)}</span>`
  const face = `waiting on you · ${w.done} of ${w.total}`
  const talk = `<div class="wo-talk"><p class="is-me">${esc(DETAIL.talk[0])}</p><p>${esc(DETAIL.talk[1])}</p></div>`
  const composer = (o) => `<div class="wo-comp"><div class="wo-pills">${pill('needs', face, { ...o, mark: change('changed') })}<span class="wo-pill">${ic('hand')}Asks · 1</span></div><div class="wo-box">Message the agent…</div></div>`
  const phone = (over = '', o = {}) => `<div class="frame wb-frame"><div class="wb-phone wo-phone dark"><div class="wb-status"><span>9:41</span><span>●●● ▮</span></div><header class="wb-phead">${ic('menu')}<span>${esc(w.name)}</span></header>${talk}${composer(o)}${over}</div></div>`
  const sheet = (inner, mark = '') => `<div class="wo-veil"></div><div class="wo-sheet"${mark}><div class="wo-grab"></div><div class="wo-shead"><b>Overview</b><span>${ic('x')}</span></div>${inner}</div>`
  const desk = (right) => `<div class="frame wb-frame"><div class="wb-win dark">${p.sidebarFor(w.name)}<main class="wb-main"><header class="wb-head">${esc(w.name)}</header><div class="wb-body"><div class="wo-main">${talk}${composer({ on: true })}</div><aside class="wb-panel wo-side"${change('new')}>${right}</aside></div></main></div></div>`
  const old = `<div class="frame wb-frame"><div class="wb-win wo-pane dark"><div class="wo-pop"${change('removed')}><div class="wo-state is-warn"><i></i>Waiting on you</div><p>${esc(DETAIL.summary)}</p><small>DONE, NEXT, Refresh. No asks, no buttons to answer with.</small></div><div class="wo-pills">${pill('needs', 'waiting on you · 3m')}</div></div></div>`

  return {
    B1: {
      name: 'Overview',
      states: [
        { id: 's1', caption: 'The plan joins the status card; your move stays right below', html: pane(full()) },
        { id: 's2', caption: '“From start to finish” unfolds in place of Done, Now and Left', html: pane(full({ open: true })) },
        { id: 's3', caption: 'No milestones yet: the card’s own done, now and next', html: pane(body(head(plain), status(plain, { age: '1h', summary: plain.summary }), running([['Browser tests', 'running 12m']]))) },
        { id: 's4', caption: 'No status yet', html: pane(body(head(silent), none, running([[silent.name, 'working · 6m']]))) },
        { id: 's5', caption: 'You replied after the card was written', html: pane(full({ age: '2h', stale: 'You replied 5m ago. This may be out of date.' })) },
        { id: 's6', caption: 'Several chats: opened from a pill, it shows that chat’s status', html: pane(full({ chat: 'From “Page captures”, one of 2 chats here' })) },
      ],
    },
    B2: {
      name: 'Status pill',
      states: [
        { id: 's1', caption: 'Phone: the pill sits above the message box and counts milestones', html: phone() },
        { id: 's2', caption: 'Phone: one press opens Overview in a sheet, with your move ready to answer', html: phone(sheet(full(), change('new')), { on: true }) },
        { id: 's3', caption: 'Desktop: the press opens the Overview tab beside the chat; pressing again closes it', html: desk(`${tabs}${full()}`) },
        { id: 's4', caption: 'What the pill says', html: `<div class="frame wb-frame"><div class="wb-win wo-pane dark"><div class="wo-faces"${change('changed')}>${[['needs', 'waiting on you · 6 of 7'], ['moving', 'working · 5 of 8'], ['moving', 'working · 35 done'], ['waiting', 'blocked · 4 of 5'], ['done', 'done'], ['moving', 'working · 5 of 8 · stale'], ['moving', 'working · 1h'], ['none', 'No status']].map(([k, l]) => `<div>${pill(k, l)}</div>`).join('')}</div></div></div>`, notes: ['Without milestones the pill keeps today’s age.'] },
        { id: 's5', caption: 'Gone: the popover with a copy of the card', html: old },
      ],
    },
  }
}
