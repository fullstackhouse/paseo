// Mockup states for area A (Workspaces): A1 Workspaces, A2 Workspace details. Both New.
// Shell and controls follow the schedules-list atlas (packages/app schedules-screen, left-sidebar);
// milestones, timeline and rows are this spec's. Dark theme, tokens only. Data: ./fixtures.mjs.
import { DETAIL, GROWN, LOG, WORKSPACES as ROWS } from './fixtures.mjs'

// The spec's order within a group: rows with a date by date, then the longest without progress.
const MONTHS = ['Dec', 'Jan', 'Feb']
const dueKey = (w) => { const [d, m] = (w.due || '99 Feb').split(' '); return MONTHS.indexOf(m) * 100 + Number(d) }
const age = (w) => { const [, n, u] = /^(\d+)(mo|d|h|m)/.exec(w.last) || [0, 0, 'm']; return n * { mo: 43200, d: 1440, h: 60, m: 1 }[u] }
const WORKSPACES = [...ROWS].sort((a, b) => dueKey(a) - dueKey(b) || age(b) - age(a))

export const WB_ICONS = {
  'panel-left': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  layers: '<path d="M4 6h16"/><path d="M4 12h10"/><path d="M4 18h13"/>',
  server: '<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6 6h.01"/><path d="M6 18h.01"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  loader: '<path d="M21 12a9 9 0 1 1-6.219-8.56"/>',
  pause: '<circle cx="12" cy="12" r="10"/><path d="M10 15V9"/><path d="M14 15V9"/>',
  gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  'arrow-right': '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  hand: '<path d="M18 11V6a2 2 0 0 0-4 0"/><path d="M14 10V4a2 2 0 0 0-4 0v2"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
}

const GROUPS = [
  ['needs', 'Needs you'],
  ['moving', 'Moving'],
  ['waiting', 'Waiting'],
  ['done', 'Ready to close'],
]

const RANK = GROUPS.map(([id]) => id)
const LABEL = Object.fromEntries(GROUPS)

export function pieces(kit) {
  const { ic, esc } = kit

  // ── shell ──────────────────────────────────────────────────────────
  const sidebarFor = (here) => `<aside class="wb-side"><div class="wb-chrome"><i></i><i></i><i></i><span>${ic('panel-left')}</span></div>
    <nav class="wb-nav">${[['plus', 'New workspace'], ['layers', 'Workspaces', !here], ['history', 'History'], ['search', 'Search']].map(([i, l, on]) => `<div class="wb-nav-row${on ? ' is-on' : ''}">${ic(i)}<span>${l}</span></div>`).join('')}</nav>
    <div class="wb-side-head">Workspaces</div>${WORKSPACES.slice(0, 9).map((w) => `<div class="wb-ws${here === w.name ? ' is-on' : ''}"><i class="is-${w.group}"></i><span>${esc(w.name)}</span></div>`).join('')}</aside>`
  const sidebar = sidebarFor()
  const hostNames = [...new Set(WORKSPACES.map((w) => w.host))]
  const switcher = (by) => `<span class="wb-seg"><small>Group by</small><span${by === 'status' ? ' class="is-on"' : ''}>Status</span><span${by === 'project' ? ' class="is-on"' : ''}>Project</span></span>`
  const filters = ({ host = 'All hosts', hosts = true, by = 'status' } = {}) => `<div class="wb-filters">${hosts ? `<span class="wb-ctl">${ic('server')}${esc(host)}${ic('chevron-down')}</span>` : ''}<span class="wb-ctl wb-search">${ic('search')}Search workspaces</span>${by ? switcher(by) : ''}</div>`
  const desktop = (list, { panel = '', f = {} } = {}) => `<div class="frame wb-frame"><div class="wb-win dark">${sidebar}<main class="wb-main"><header class="wb-head">Workspaces</header><div class="wb-body"><div class="wb-list">${filters(f)}${list}</div>${panel}</div></main></div></div>`
  const phone = (title, content, { back = false } = {}) => `<div class="frame wb-frame"><div class="wb-phone dark"><div class="wb-status"><span>9:41</span><span>●●● ▮</span></div><header class="wb-phead">${ic(back ? 'arrow-left' : 'menu')}<span>${esc(title)}</span></header>${content}</div></div>`
  const pane = (content) => `<div class="frame wb-frame"><div class="wb-pane dark">${content}</div></div>`

  // ── progress ───────────────────────────────────────────────────────
  const progress = (w) => {
    if (w.noCard) return '<span class="wb-muted">No status yet</span>'
    if (w.openEnded) return `<span class="wb-prog"><span class="wb-segs is-open"><i class="is-done"></i><i class="is-current"></i></span><span class="wb-count"><b>${w.done} done</b> · ongoing</span></span>`
    if (!w.total) return '<span class="wb-muted">No milestones yet</span>'
    const cur = w.group === 'done' ? 0 : 1
    const segs = Array.from({ length: w.total }, (_, i) => `<i class="${i < w.done ? 'is-done' : i < w.done + cur ? 'is-current' : ''}"></i>`).join('')
    return `<span class="wb-prog"><span class="wb-segs">${segs}</span><span class="wb-count"><b>${w.done} of ${w.total}</b>${w.was ? ` · was ${w.was}` : ''}</span></span>`
  }
  const due = (w) => (w.due ? `<span class="wb-due${w.overdue ? ' is-over' : ''}">${esc(w.due)}${w.overdue ? ' · overdue' : ''}</span>` : '')
  const where = (w, o) => `<span class="wb-where">${esc(w.project)}${o.hosts === false ? '' : ` · ${esc(w.host)}`}</span>`
  const more = (n, what) => (n > 0 ? `<small>+${n} ${what}</small>` : '')

  // ── rows: one order at every width ─────────────────────────────────
  // What it is (name, goal, where), then the plan in time order (count, Done, Now, Left), then whose move it is.
  const meta = (w, o) => `<span class="wb-where">${o.status ? `<b class="is-${w.group}">${LABEL[w.group]}</b>` : esc(w.project)} · ${esc(w.host)}${w.last ? ` · ${esc(w.last)}` : ''}${w.stale ? ' · <em>may be out of date</em>' : ''}</span>`
  const ident = (w, o) => `<div class="wb-id"><b>${esc(w.name)}</b>${w.goal ? `<span class="wb-goal">${esc(w.goal)}</span>` : ''}${meta(w, o)}</div>`
  const line = (label, text, cls = '') => `<div class="wb-ln ${cls}"><i>${label}</i><span>${text}</span></div>`
  const items = (list, n, what) => `${list.map(esc).join(' · ')}${more(n, what)}`
  const plan = (w, n, { move: showMove = true, brief = false } = {}) => {
    if (w.noCard) return `<div class="wb-plan"><span class="wb-muted">This agent hasn’t said what it is doing.</span><span class="wb-btn wb-sm">Ask for status</span></div>`
    const d = w.d.slice(-n)
    const l = w.l.slice(0, n)
    const rest = w.total ? w.total - w.done - (w.now ? 1 : 0) - l.length : w.l.length - l.length
    const bar = /<span class="wb-segs.*?<\/i><\/span>/.exec(progress(w))
    const theirs = w.group === 'needs' || w.group === 'waiting'
    const head = bar ? line(w.openEnded ? `${w.done} done` : `${w.done} of ${w.total}`, `${bar[0]}${w.was ? `<small>was ${w.was}</small>` : ''}${w.openEnded ? '<small>ongoing</small>' : ''}`, 'is-count') : line('', 'No milestones yet')
    if (brief) return `<div class="wb-plan">${head}</div>`
    const now = w.now ? `<b>${esc(w.now)}</b>${!theirs && w.act ? ` <small>${esc(w.act)}</small>` : ''}${theirs && w.act ? '' : ` ${due(w)}`}` : 'Everything is finished'
    const move = showMove && theirs && w.act ? line(w.group === 'needs' ? 'You' : 'Waits for', `${esc(w.act)} ${due(w)}${w.more ? `<small>+${w.more} more</small>` : ''}`, `is-move is-${w.group}`) : ''
    return `<div class="wb-plan">${head}${d.length ? line('Done', items(d, w.done - d.length, 'earlier')) : ''}${line('Now', now, 'is-now')}${l.length ? line('Left', items(l, rest, 'more')) : ''}${move}</div>`
  }
  const row = (w, o = {}) => `<div class="wb-row${o.open === w.name ? ' is-open' : ''}${o.dim === w.host ? ' is-dim' : ''}${o.phone ? ' is-phone' : ''}">${ident(w, o)}${plan(w, o.narrow ? 1 : 2)}</div>`
  const section = (label, rows, o) => (rows.length ? `<section class="wb-group"><div class="wb-ghead"><div><b>${esc(label)}</b><span>${rows.length}</span></div></div><div class="wb-card">${rows.map((w) => row(w, o)).join('')}</div></section>` : '')
  const list = (rows, o = {}) => `<div class="wb-scroll">${o.before || ''}${GROUPS.map(([id, label]) => section(label, rows.filter((w) => w.group === id), o)).join('')}</div>`
  // By project: the project with the most urgent row first; its rows in status order.
  const byProject = (rows, o = {}) => {
    const ranked = [...rows].sort((a, b) => RANK.indexOf(a.group) - RANK.indexOf(b.group))
    return `<div class="wb-scroll">${o.before || ''}${[...new Set(ranked.map((w) => w.project))].map((p) => section(p, ranked.filter((w) => w.project === p), { ...o, status: true })).join('')}</div>`
  }
  const note = (text) => `<div class="wb-note">${esc(text)}</div>`

  // ── details ────────────────────────────────────────────────────────
  const ICON = { start: '', goal: '', done: 'check', current: '', left: '', dropped: '', added: 'plus' }
  const step = (s) => `<li class="is-${s.k}"><i>${ICON[s.k] ? ic(ICON[s.k]) : ''}</i><span class="wb-when">${esc(s.d || '')}</span><span class="wb-what">${s.label ? `<small>${esc(s.label)}</small>` : ''}<span>${esc(s.t)}</span></span></li>`
  const timeline = (d) => `<ul class="wb-line">${d.steps.map(step).join('')}</ul>`
  const details = (d, { offline = '' } = {}) => {
    const w = d.w
    return `<div class="wb-dhead"><div><b>${esc(w.name)}</b>${where(w, {})}</div><span class="wb-x">${ic('x')}</span></div>
    <div class="wb-dtop">${progress(w)}<span class="wb-btn is-primary${offline ? ' is-off' : ''}">Open workspace${ic('arrow-right')}</span></div>
    ${offline ? note(offline) : ''}
    ${d.asks.length ? `<div class="wb-dsec"><h4>Your move</h4>${d.asks.map((a) => `<div class="wb-ask">${ic('hand')}<span>${esc(a)}</span></div>`).join('')}</div>` : ''}
    <div class="wb-dsec"><h4>From start to finish</h4>${timeline(d)}${d.none ? `<div class="wb-ask is-plain"><span>This agent hasn't listed milestones.</span><span class="wb-btn wb-sm">Ask for milestones</span></div>` : ''}</div>
    <div class="wb-all">All ${d.updates} updates${ic('chevron-right')}</div>`
  }
  const panel = (inner) => `<aside class="wb-panel">${inner}</aside>`
  const log = (d) => `<div class="wb-dhead"><div class="wb-back">${ic('arrow-left')}<b>All ${d.updates} updates</b></div><span class="wb-x">${ic('x')}</span></div><div class="wb-log">${LOG.map((l) => `<div><small>${esc(l.d)} · ${esc(l.s)}</small><span>${esc(l.t)}</span></div>`).join('')}</div>`
  const empty = `<div class="wb-empty">${ic('layers')}<b>No open workspaces</b><span class="wb-btn is-primary">${ic('plus')}New workspace</span></div>`
  return { sidebarFor, plan, timeline, switcher, desktop, phone, pane, list, byProject, note, details, panel, log, empty, hostNames }
}

export function workspacesMockups(kit) {
  const p = pieces(kit)
  const all = WORKSPACES
  const host = p.hostNames[1]
  const off = all.filter((w) => w.host === host).length
  const open = DETAIL.w.name
  const lite = (extra) => ({ ...DETAIL, ...extra })
  const withPanel = (inner, w = DETAIL.w) => p.desktop(p.list(all, { narrow: true, open: w.name }), { panel: p.panel(inner) })
  const ongoing = all.find((w) => w.openEnded)
  const plain = all.find((w) => !w.total && !w.openEnded && !w.noCard)
  return {
    A1: {
      name: 'Workspaces',
      states: [
        { id: 's1', caption: 'Morning: every workspace on three hosts, what needs you on top', html: p.desktop(p.list(all)), notes: ['Every row has one order: what it is, then the plan in time order (done, now, left), then whose move it is.', 'Includes the odd rows: scope that grew, no milestones, work without an end, no status card, a card that may be out of date.', 'Pressing a row opens A2.'] },
        { id: 's2', caption: 'Filtered to one host', html: p.desktop(p.list(all.filter((w) => w.host === host)), { f: { host } }) },
        { id: 's3', caption: 'Nothing needs you', html: p.desktop(p.list(all.filter((w) => w.group !== 'needs'), { before: p.note('Nothing needs you right now.') })) },
        { id: 's4', caption: 'One host is offline: its rows stay, dimmed', html: p.desktop(p.list(all, { dim: host, before: p.note(`${host} is offline. Its ${off} workspaces show their last known state.`) })) },
        { id: 's5', caption: 'No workspaces, one host', html: p.desktop(p.empty, { f: { hosts: false, by: '' } }) },
        { id: 's6', caption: 'Phone', html: p.phone('Workspaces', p.list(all, { narrow: true, phone: true, before: p.switcher('status') })) },
        { id: 's7', caption: 'Grouped by project: the project with the most urgent row first, each row names its status', html: p.desktop(p.byProject(all), { f: { by: 'project' } }) },
        { id: 's8', caption: 'Phone, grouped by project', html: p.phone('Workspaces', p.byProject(all, { narrow: true, phone: true, before: p.switcher('project') })) },
      ],
    },
    A2: {
      name: 'Workspace details',
      states: [
        { id: 's1', caption: 'How it started, what is done, what is left', html: withPanel(p.details(DETAIL)) },
        { id: 's2', caption: 'The scope changed: added and dropped milestones', html: withPanel(p.details(lite({ asks: [], ...GROWN })), GROWN.w) },
        { id: 's3', caption: 'Work without an end: finished milestones and the current one', html: withPanel(p.details(lite({ w: ongoing, asks: [], steps: [ongoing.start, { k: 'added', d: '', t: `Show ${ongoing.done - 3} earlier` }, ...ongoing.recent] })), ongoing) },
        { id: 's4', caption: 'No milestones yet', html: withPanel(p.details(lite({ w: plain, asks: [], none: true, steps: plain.steps })), plain) },
        { id: 's5', caption: 'All updates, newest first', html: withPanel(p.log(DETAIL)) },
        { id: 's6', caption: 'The host goes offline while the details are open', html: withPanel(p.details(DETAIL, { offline: `${DETAIL.w.host} is offline` })) },
        { id: 's7', caption: 'Phone: the details fill the screen', html: p.phone('Details', p.details(DETAIL), { back: true }) },
      ],
    },
  }
}
