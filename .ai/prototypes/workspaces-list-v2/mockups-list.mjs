// Mockup states for area A: A1 Workspaces and A2 Workspace details.
// The shell, the details, the list and the data are the workspaces-bird-view atlas's; only the board is drawn here.
import { DETAIL, WORKSPACES as ROWS } from '../workspaces-bird-view/fixtures.mjs'
import { WB_ICONS, pieces } from '../workspaces-bird-view/mockups-workspaces.mjs'

export const WL_ICONS = {
  ...WB_ICONS,
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
  checks: '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  folders: '<path d="M20 17a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3.9a2 2 0 0 1-1.69-.9l-.81-1.2a2 2 0 0 0-1.67-.9H8a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2Z"/><path d="M2 8v11a2 2 0 0 0 2 2h14"/>',
}

// Where each one stands, in the agent's words: its status card's own sentence, at the length real ones have.
const STANDS = {
  'Flights to Lisbon': 'Four weeks are compared and three flights are left. The cheapest one went up by 60 since last week.',
  'Leaking roof claim': 'The insurer has the claim and wants a roofer’s opinion. The email to the roofer is written and waits for your go-ahead.',
  'New hire: Ola Lis': 'The contract is drafted and the welcome mail is out. Her accounts are next, and only an admin can create the first one.',
  'Marketplace teardowns': 'Six of seven teardowns are finished. The last one, Tradely, is behind a login that only you can pass.',
  'CI bill under $3k': 'Tests run on fewer machines and in batches, which already saves about a third. Measuring for two days whether merges got slower.',
  'Edits no longer clash': 'Shipments and addresses can be edited by two people at once. Products are built and their last checks are running.',
  'Lists on shared code': '35 lists are moved over. Work orders are next; another change touched the same code, so I am fixing the conflict.',
  'Record history labels': 'Every change now has a plain name. It is built but not pushed; browser tests are running.',
  'Pantry moved to one cluster': 'Pantry runs on the shared cluster and the old one is gone. Tonight’s import shows whether the stuck jobs are really fixed.',
  'Weekly meal picker': 'It works when started by hand. The first run on its own is on Saturday at 08:00.',
  'Ledger security sweep': 'Every serious alert is fixed or closed. The last change waits for Sam’s review.',
  'Wall switches replaced': 'All three switches work and the old ones are gone. Nothing is left to do.',
}
const ASKS = {
  'Flights to Lisbon': 'Which dates and flight should I take?',
  'Leaking roof claim': 'Send the roofer the email with the attic photos and the inspector’s note?',
  'New hire: Ola Lis': 'Create her mail account in the admin panel',
  'Marketplace teardowns': 'Log in to the Tradely trial',
}
const MONTHS = ['Dec', 'Jan', 'Feb']
const dueKey = (w) => { const [d, m] = (w.due || '99 Feb').split(' '); return MONTHS.indexOf(m) * 100 + Number(d) }
const ALL = [...ROWS].sort((a, b) => dueKey(a) - dueKey(b))
const GROUPS = [['needs', 'Needs you'], ['moving', 'Moving'], ['waiting', 'Waiting'], ['done', 'Ready to close']]
const by = (name) => ALL.find((w) => w.name === name)

function drawing(kit) {
  const { ic, esc, change } = kit
  const p = pieces(kit)

  // ── a card: what it is, where it stands, what it asks, then its facts ─
  const fact = (icon, text, cls = '') => `<span class="wl-fact ${cls}">${ic(icon)}${esc(text)}</span>`
  const count = (w) => (w.openEnded ? `${w.done} done` : w.total ? `${w.done} of ${w.total}` : '')
  const facts = (w) => `<div class="wl-foot">${[
    [w.due ? fact('calendar', `${w.due}${w.overdue ? ' · overdue' : ''}`, w.overdue ? 'is-over' : '') : '', count(w) ? fact('checks', count(w)) : '', w.last ? fact('clock', `${w.last}${w.stale ? ' · may be out of date' : ''}`, w.stale ? 'is-warn' : '') : ''],
    [fact('folder', w.project), fact('server', w.host)],
  ].map((line) => line.join('')).filter(Boolean).map((line) => `<div>${line}</div>`).join('')}</div>`
  const stands = (w) => `<p class="wl-stands${w.noCard ? ' is-none' : ''}">${esc(STANDS[w.name] || 'This agent hasn’t said what it is doing.')}</p>`
  const asks = (w) => (ASKS[w.name] ? `<div class="wl-asks">${ic('hand')}<span>${esc(ASKS[w.name])}${w.more ? ` <small>+${w.more} more</small>` : ''}</span></div>` : '')
  const card = (w, o) => `<div class="wl-row${o.open === w.name ? ' is-open' : ''}${o.dim === w.host ? ' is-dim' : ''}"><div class="wl-l"><b>${esc(w.name)}</b></div>${stands(w)}${asks(w)}${facts(w)}${w.noCard ? '<span class="wb-btn wb-sm">Ask for status</span>' : ''}</div>`

  // ── the board, and the switch that picks it ────────────────────────
  const column = (id, title, rows, o) => `<section class="wl-group"><h3 class="${rows.length ? `is-${id}` : ''}">${title}<span>${rows.length}</span></h3>${rows.map((w) => card(w, o)).join('') || '<p class="wl-none">None</p>'}</section>`
  const board = (rows, o = {}) => `<div class="wl-board"${change('new')}>${GROUPS.map(([id, title]) => column(id, title, rows.filter((w) => w.group === id), o)).join('')}</div>`
  const view = (on) => `<span class="wb-seg"${change('new')}><small>View</small><span${on === 'list' ? ' class="is-on"' : ''}>List</span><span${on === 'board' ? ' class="is-on"' : ''}>Board</span></span>`
  const filters = (on, by) => `<div class="wl-filters"><span class="wl-pick">${ic('server')}All hosts${ic('chevron-down')}</span><span class="wl-pick">${ic('folders')}All projects${ic('chevron-down')}</span>${view(on)}${by ? p.switcher(by) : ''}<span class="wb-ctl wb-search">${ic('search')}Search workspaces</span></div>`
  const wide = (rows, o) => `<div class="wl-wideboard">${filters('board')}${board(rows, o)}</div>`
  const listed = (list, by) => `<div class="wl-wideboard">${filters('list', by)}${list}</div>`

  // ── where it sits ──────────────────────────────────────────────────
  const win = (inner, { panel = '', width = '' } = {}) => `<div class="frame wb-frame"><div class="wb-win ${width} dark">${p.sidebarFor()}<main class="wb-main"><header class="wb-head">Workspaces</header><div class="wb-body">${inner}${panel}</div></main></div></div>`

  // ── details: the goal joins the name, the question gets its buttons ─
  const question = (w, more, { offline } = {}) => `<div class="wb-dsec"><h4>Your move</h4><div class="wl-q"${change('changed')}><b>${esc(ASKS[w.name])}</b><p>He needs both to say when he can come. The insurer pays only after he has seen the attic.</p>${offline ? '' : '<div class="wl-btns"><span class="wb-btn is-primary">Send it</span><span class="wb-btn">Show me first</span><span class="wb-btn">Reply</span></div>'}</div>${more.map((t) => `<div class="wl-q is-shut"><span>${esc(t)}</span>${ic('chevron-down')}</div>`).join('')}</div>`
  const details = (w, extra, opts = {}) => p.details({ ...DETAIL, asks: [], w, ...extra }, opts)
    .replace('</div><span class="wb-x">', `<p class="wl-goal"${change('new')}>${esc(w.goal)}</p></div><span class="wb-x">`)
    .replace('<div class="wb-dsec"><h4>From start', `${question(w, extra.others, opts)}<div class="wb-dsec"><h4>Where it stands</h4><p class="wl-now">${esc(STANDS[w.name])}</p></div><div class="wb-dsec"><h4>From start`)
  return { p, win, wide, listed, details }
}

const ROOF = {
  others: ['Accept the insurer’s date for the inspection?', 'Pay the 120 deposit to the roofer?'],
  steps: [
    { k: 'start', d: '14 Dec', label: 'Started as', t: 'Find out why the attic is damp' },
    { k: 'done', d: '15 Dec', t: 'Photos and dates collected' },
    { k: 'done', d: '17 Dec', t: 'Inspector visited' },
    { k: 'done', d: '20 Dec', t: 'Cause agreed with the inspector' },
    { k: 'done', d: '22 Dec', t: 'Claim sent to the insurer' },
    { k: 'current', d: 'now', t: 'Roofer confirms a visit' },
    { k: 'left', t: 'Insurer decides' },
    { k: 'left', t: 'Repair is done' },
  ],
  updates: 31,
}

export function listMockups(kit) {
  const d = drawing(kit)
  const roof = by('Leaking roof claim')
  return {
    A1: {
      name: 'Workspaces',
      unused: 's6 (the phone keeps today’s list)',
      states: [
        { id: 's1', caption: 'Board: 13 workspaces on three hosts', html: d.win(d.wide(ALL)), notes: ['Pressing a card opens A2.', 'Each device remembers whether it shows the list or the board.'] },
        { id: 's2', caption: 'Board on a wide monitor (1920): the same four columns, wider', html: d.win(d.wide(ALL), { width: 'wl-wide' }) },
        { id: 's3', caption: 'List grouped by project, as today', html: d.win(d.listed(d.p.byProject(ALL, { narrow: true }), 'project')) },
        { id: 's4', caption: 'Board: nothing needs you, and one host is offline', html: d.win(d.wide(ALL.filter((w) => w.group !== 'needs'), { dim: 'build-box' })) },
        { id: 's5', caption: 'Phone: the list, as today, without the switch', html: d.p.phone('Workspaces', d.p.list(ALL, { narrow: true, phone: true, before: d.p.switcher('status') })) },
        { id: 's7', caption: 'List, the default: as today, with the switch above it', html: d.win(d.listed(d.p.list(ALL, { narrow: true }), 'status')) },
      ],
    },
    A2: {
      name: 'Workspace details',
      states: [
        { id: 's1', caption: 'Pressing a card opens the details over the board; you can answer there', html: d.win(d.wide(ALL, { open: roof.name }), { panel: d.p.panel(d.details(roof, ROOF)).replace('wb-panel', 'wb-panel wl-over') }) },
        { id: 's2', caption: 'Phone: the details fill the screen', html: d.p.phone('Workspaces', d.details(roof, ROOF), { back: true }) },
        { id: 's3', caption: 'The host is offline: the question shows, the buttons don’t', html: d.p.phone('Workspaces', d.details(roof, ROOF, { offline: 'studio-mac is offline.' }), { back: true }) },
      ],
    },
  }
}
