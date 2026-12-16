// Mockup states for area A (Schedules): A1 Schedules, A2 Runs (sheet), A3 Edit schedule (sheet),
// and the comparison rows of open question Q6 (where a schedule's description comes from).
// Anatomy follows packages/app/src/screens/schedules-screen.tsx and components/schedules/
// (schedules-needs-you, schedule-row, schedule-runs-sheet, schedule-form-sheet, cadence-editor);
// the sidebar shell is copied from the host-load atlas. Dark theme, tokens only, fictional data.
// A1, A2 and A3 are Changed: kit.change marks what differs from today. Q6 cells use kit.unmarked.
// Nothing is cut or hover-only (decision 6): names and descriptions wrap, a Failed reason and an
// out-of-project folder show in the row.

export const SL_ICONS = {
  'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'panel-left': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  'calendar-clock': '<path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h5"/><path d="M17.5 17.5 16 16.3V14"/><circle cx="16" cy="16" r="6"/>',
  'folder-plus': '<path d="M12 10v6"/><path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  server: '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
  gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
  activity: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
  'more-vertical': '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>',
  'x-circle': '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
  'arrow-up-right': '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
  'external-link': '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  'git-branch': '<line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
}

// ── fixtures (fictional) ─────────────────────────────────────────────
// Now is Wed Dec 16, 11:00 on the device (Europe/Lisbon). Groups sort A–Z; rows by next run,
// paused / agent-gone rows last. last.kind: ok | fail | needs | running | never.
// desc: the schedule's one-sentence description (Q6 (a), recommended); absent → the name alone.
// folder: shown in the row when it is not the group's project folder (~/work/<group>).
const ACTIVE = [
  { group: 'atlas-web', rows: [
    { name: 'Atlas web: visual regression pass', desc: 'Screenshots every page against main and opens a PR when a diff is intended.', folder: '~/work/atlas-web', when: 'Weekdays 09:00', last: { kind: 'ok', ago: '2h ago' }, next: 'in 22h', host: 'build-box' },
    { name: 'Release notes draft', folder: '~/work/atlas-web', when: 'Once, Dec 22 09:00', last: { kind: 'never' }, next: 'in 6d', host: 'studio-mac' },
    { name: 'Check on the checkout PR', desc: 'Nudges the checkout agent until its PR is green.', folder: '~/work/atlas-web', heartbeat: true, when: 'Every 30 min', last: { kind: 'ok', ago: '25m ago' }, badge: ['Agent gone', 'danger'], host: 'studio-mac' },
  ] },
  { group: 'ledger', rows: [
    { name: "Ledger: reconcile yesterday's invoices", desc: 'Matches yesterday’s invoices against the bank export and lists every mismatch.', folder: '~/work/ledger', when: 'Daily 06:00', last: { kind: 'fail', ago: '5h ago', reason: 'Daemon restarted before the scheduled run completed' }, next: 'in 19h', host: 'lab-mini' },
    { name: 'Ledger weekly digest', desc: 'Posts a Monday digest of merged PRs, open incidents and failing checks.', folder: '~/.local/share/routines/ledger', when: 'Mon 10:00 Warsaw', last: { kind: 'needs', count: 3 }, next: 'in 5d', host: 'build-box' },
    { name: 'Ledger: archive old exports', desc: 'Moves exports older than a year to cold storage.', folder: '~/work/ledger', when: 'Monthly, 1st 03:00', last: { kind: 'ok', ago: '15d ago' }, badge: ['Paused', 'muted'], host: 'build-box' },
  ] },
  { group: 'orbit', rows: [
    { name: 'Orbit main CI: auto-fix flakes and red main on every push to the release branches', desc: 'Keeps main and the release branches green: reruns flaky tests, fixes the obvious failures and merges low-risk fixes.', folder: '~/.local/share/routines/orbit', when: '*/7 9-17 * * 1-5', mono: true, last: { kind: 'running' }, next: 'in 7m', host: 'build-box' },
    { name: 'Orbit flake triage', desc: 'Files one issue per new flaky test with its last three failures.', folder: '~/work/orbit', when: 'Every hour', last: { kind: 'ok', ago: '40m ago' }, next: 'in 20m', host: 'studio-mac' },
    { name: 'Nightly dependency audit', desc: 'Checks every lockfile for advisories and opens one PR per safe upgrade.', folder: '~/work/orbit', when: 'Daily 01:00', last: { kind: 'ok', ago: '10h ago' }, next: 'in 14h', host: 'lab-mini' },
    { name: 'Orbit: weekly bundle size report', folder: '~/work/orbit', when: 'Fri 17:00', last: { kind: 'never' }, next: 'in 2d', host: 'lab-mini' },
  ] },
  { group: 'pantry', rows: [
    { name: 'Pantry receipt OCR check', desc: 'Runs the receipt samples through OCR and flags any total that changed.', folder: '~/work/pantry', when: 'Every 6 hours', last: { kind: 'never' }, next: 'in 1h', host: 'lab-mini' },
    { name: 'Pantry: refresh seed data', desc: 'Rebuilds the demo database from the latest product catalogue.', folder: '~/work/pantry', prompt: 'Rebuild the seed data and retry flake-prone fixtures.', when: 'Weekdays 07:30', last: { kind: 'ok', ago: '3h ago' }, next: 'in 20h', host: 'studio-mac' },
  ] },
]

const ENDED = [
  { group: 'atlas-web', rows: [
    { name: 'Launch checklist sweep', desc: 'Walked the launch checklist once and reported what was still open.', folder: '~/work/atlas-web', when: 'Once, Dec 2 09:00', last: { kind: 'ok', ago: '14d ago' }, badge: ['Finished', 'muted'], host: 'studio-mac' },
  ] },
  { group: 'ledger', rows: [
    { name: 'Ledger Q3 close helper', desc: 'Prepared the quarter-close checklist each evening.', folder: '~/work/ledger', when: 'Daily 18:00', last: { kind: 'ok', ago: '1mo ago' }, badge: ['Expired', 'muted'], host: 'build-box' },
    { name: 'Ledger migration dry runs', folder: '~/work/ledger', when: 'Every 2 hours', last: { kind: 'fail', ago: '9d ago', reason: 'Agent exited with code 1' }, badge: ['Finished', 'muted'], host: 'lab-mini' },
  ] },
  { group: 'orbit', rows: [
    { name: 'Orbit beta feedback digest', desc: 'Summarised new beta feedback for the morning stand-up.', folder: '~/work/orbit', when: 'Weekdays 08:00', last: { kind: 'needs', count: 1 }, badge: ['Expired', 'muted'], host: 'build-box' },
  ] },
]

// Q6: the ledger group as each option would describe it (step 1).
const Q6_LEDGER = {
  a: [
    { name: 'Ledger main CI keeper', desc: 'Keeps ledger’s main CI green: fixes flaky tests and merges low-risk fixes.', folder: '~/.local/share/routines/ledger', when: 'Every 4 hours', last: { kind: 'ok', ago: '1h ago' }, next: 'in 3h', host: 'build-box' },
    { name: "Ledger: reconcile yesterday's invoices", folder: '~/work/ledger', when: 'Daily 06:00', last: { kind: 'ok', ago: '5h ago' }, next: 'in 19h', host: 'lab-mini' },
    { name: 'Ledger weekly digest', desc: 'Posts a Monday digest of merged PRs, open incidents and failing checks.', folder: '~/.local/share/routines/ledger', when: 'Mon 10:00 Warsaw', last: { kind: 'ok', ago: '2d ago' }, next: 'in 5d', host: 'build-box' },
  ],
  b: [
    'Unattended run, every 4h: keep ledger CI on main green.',
    'You are a careful bookkeeping assistant working in the ledger repository.',
    'Scheduled run (Paseo schedule on build-box). Work ONLY in the dedicated clone at ~/.local/share/routines/ledger.',
  ],
  c: [
    'Keeps ledger’s main CI green: fixes flaky tests and merges low-risk fixes.',
    'Matches yesterday’s invoices against the bank export and lists mismatches.',
    'Summarises last week’s merged PRs, incidents and failing checks every Monday.',
  ],
}

const pick = (groups, keep) => groups
  .map((g) => ({ ...g, rows: g.rows.filter(keep) }))
  .filter((g) => g.rows.length)

function pieces(kit) {
  const { ic, esc, change } = kit

  // ── sidebar shell (desktop window 1200) ────────────────────────────
  const sidebar = `<aside class="sl-side">
    <div class="sl-chrome"><i></i><i></i><i></i><span>${ic('panel-left')}</span></div>
    <nav class="sl-side-nav">${[['plus', 'New workspace'], ['history', 'History'], ['search', 'Search']].map(([i, l]) => `<div class="sl-side-row">${ic(i)}<span>${l}</span></div>`).join('')}</nav>
    <div class="sl-side-head"><span>Workspaces</span></div>
    <div class="sl-proj"><span class="sl-avatar">L</span><span>ledger</span></div>
    <div class="sl-ws"><i class="sl-wsdot is-warn"></i><span class="sl-ws-title">Ledger weekly digest</span><span class="sl-ws-time">2d</span></div>
    <div class="sl-ws"><i class="sl-wsdot is-warn"></i><span class="sl-ws-title">Ledger weekly digest</span><span class="sl-ws-time">9d</span></div>
    <div class="sl-proj"><span class="sl-avatar">O</span><span>orbit</span></div>
    <div class="sl-ws"><i class="sl-wsdot is-run"></i><span class="sl-ws-title">Orbit main CI: auto-fix flakes…</span><span class="sl-ws-time">3m</span></div>
    <div class="sl-ws"><i class="sl-wsdot"></i><span class="sl-ws-title">fix-login-timeout</span><span class="sl-ws-time">1h</span></div>
    <div class="sl-spacer"></div>
    <div class="sl-foot-icons"><span>${ic('folder-plus')}<b class="is-on">${ic('calendar-clock')}</b>${ic('server')}</span><span>${ic('help')}${ic('settings')}</span></div>
  </aside>`

  const desktop = (content, { overlay = '', tall = false } = {}) => `<div class="frame sl-frame"><div class="sl-win dark${tall ? ' sl-win-tall' : ''}">
    ${sidebar}<main class="sl-main"><header class="sl-head">Schedules</header>${content}</main>${overlay}
  </div></div>`

  const phone = (content) => `<div class="frame sl-frame sl-frame-phone"><div class="sl-phone dark">
    <div class="sl-status"><span>9:41</span><span>●●● ▮</span></div>
    <header class="sl-phead">${ic('menu')}<span>Schedules</span></header>${content}
  </div></div>`

  // Comparison cell: the list column alone, or a sheet alone, 940 wide at one scale (from --sl-scale).
  const pane = (content, { narrow = false } = {}) => `<div class="frame sl-frame"><div class="sl-pane dark${narrow ? ' is-narrow' : ''}">${content}</div></div>`

  // ── filter row ──────────────────────────────────────────────────────
  const hostFilter = `<span class="sl-select">${ic('server')}<span>All hosts</span>${ic('chevron-down')}</span>`
  const search = (q) => `<span class="sl-search${q ? ' has-value' : ''}"${change('new')}>${ic('search')}<span>${q ? esc(q) : 'Search schedules'}</span>${q ? `<i class="sl-clear">${ic('x')}</i>` : ''}</span>`
  const seg = (tab) => `<span class="sl-seg">${['Active', 'Ended'].map((t) => `<span class="${t === tab ? 'is-active' : ''}">${t}</span>`).join('')}</span>`
  const newBtn = `<span class="sl-btn">${ic('plus')}New schedule</span>`
  const filters = ({ q = '', tab = 'Active', hosts = true } = {}) => `<div class="sl-filters"><div class="sl-filter-controls">${hosts ? hostFilter : ''}${search(q)}${seg(tab)}</div>${newBtn}</div>`
  const phoneFilters = ({ q = '', tab = 'Active' } = {}) => `<div class="sl-filters is-phone">${hostFilter}${seg(tab)}<span class="sl-btn">${ic('plus')}New schedule</span>${search(q)}</div>`

  // ── cells ───────────────────────────────────────────────────────────
  const mark = (text, q) => {
    if (!q) return esc(text)
    const i = text.toLowerCase().indexOf(q.toLowerCase())
    return i < 0 ? esc(text) : `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + q.length))}</mark>${esc(text.slice(i + q.length))}`
  }
  const lastRun = (last, { old = false } = {}) => {
    if (old) return last.kind === 'never' ? '<span class="sl-last is-never">Never</span>' : `<span class="sl-last is-time">${esc(last.ago || '5m ago')}</span>`
    switch (last.kind) {
      case 'ok': return `<span class="sl-last is-ok">${ic('check')}<span>${esc(last.ago)}</span></span>`
      case 'fail': return `<span class="sl-last is-fail">${ic('x-circle')}<span>Failed</span><small>${esc(last.ago)}</small></span>`
      case 'needs': return `<span class="sl-last is-needs">Needs you${last.count > 1 ? ` · ${last.count}` : ''}${ic('arrow-up-right')}</span>`
      case 'running': return '<span class="sl-last is-running"><i></i><span>Running</span></span>'
      default: return '<span class="sl-last is-never">Never</span>'
    }
  }
  // The reason of a failed run, in full under Failed (decision 6).
  const reason = (last, old) => (last.kind === 'fail' && last.reason && !old ? `<span class="sl-reason"${change('new')}>${esc(last.reason)}</span>` : '')
  const badge = ([label, tone]) => `<span class="sl-badge is-${tone}">${esc(label)}</span>`
  const nextRun = (r, removedActive) => (r.badge ? badge(r.badge) : `<span class="sl-next">${esc(r.next)}</span>${removedActive ? `<span class="sl-badge is-ok"${change('removed')}>Active</span>` : ''}`)
  const when = (r) => `<span class="sl-when${r.mono ? ' is-mono' : ''}">${esc(r.when)}</span>`
  const glyph = (r) => `<span class="sl-glyph">${ic(r.heartbeat ? 'activity' : 'bot')}</span>`
  const kebab = `<span class="sl-kebab">${ic('more-vertical')}</span>`
  // Name, then description, then the folder when it is not the group's project folder.
  const outside = (r) => r.folder && r.group && r.folder !== `~/work/${r.group}`
  const nameBlock = (r, q) => `<span class="sl-name-text">${mark(r.name, q)}</span>${r.desc ? `<span class="sl-desc"${change('new')}>${esc(r.desc)}</span>` : ''}${outside(r) ? `<span class="sl-folder"${change('new')}>${esc(r.folder).replaceAll('/', '/<wbr>')}</span>` : ''}`

  // ── desktop rows: one row, columns aligned to the name's first line ──
  // opts: hosts (column), q (search highlight), old (host names whose rows show time only),
  // press (name of a row whose Last run is pressed), removed (s1: draw what leaves the row).
  const row = (r, o) => {
    const old = o.old && o.old.includes(r.host)
    const pressed = o.press === r.name
    const oldMeta = o.removed ? `<span class="sl-oldmeta"${change('removed')}>${esc(r.group)} · ${esc(r.host)} · Created 2d ago · Last run ${esc(r.last.ago || 'never')}</span>` : ''
    return `<div class="sl-row${pressed ? ' is-hover' : ''}"${change('changed')}>
      ${glyph(r)}
      <span class="sl-cell sl-name">${nameBlock(r, o.q)}${oldMeta}</span>
      <span class="sl-cell">${when(r)}</span>
      <span class="sl-cell${pressed ? ' is-pressable-hover' : ''}">${lastRun(r.last, { old })}${reason(r.last, old)}</span>
      <span class="sl-cell">${nextRun(r, o.removed && !r.badge)}</span>
      ${o.hosts ? `<span class="sl-cell sl-host">${esc(r.host)}</span>` : ''}
      ${kebab}
    </div>`
  }
  const colHead = (hosts) => `<div class="sl-colhead${hosts ? '' : ' no-host'}"${change('new')}><span></span><span>Name</span><span>When</span><span>Last run</span><span>Next run</span>${hosts ? '<span>Host</span>' : ''}<span></span></div>`
  const groupHead = (g) => `<div class="sl-ghead"${change('new')}><b>${esc(g.group)}</b><span>· ${g.rows.length}</span></div>`
  const group = (g, opts) => `<section class="sl-group">${groupHead(g)}<div class="sl-card${opts.hosts ? '' : ' no-host'}">${g.rows.map((r) => row({ ...r, group: g.group }, opts)).join('')}</div></section>`
  const list = (groups, o = {}) => {
    const opts = { hosts: true, ...o }
    return `${colHead(opts.hosts)}${groups.map((g) => group(g, opts)).join('')}`
  }

  // ── phone rows: name; description (folder); When · Last run · Next run ──
  const phoneRow = (r) => `<div class="sl-prow"${change('changed')}>
    <div class="sl-prow-top"><span class="sl-prow-text">${nameBlock(r)}</span>${kebab}</div>
    <div class="sl-prow-meta">${when(r)}<i>·</i>${lastRun(r.last)}<i>·</i>${r.badge ? badge(r.badge) : `<span class="sl-next">${esc(r.next)}</span>`}</div>
    ${reason(r.last)}
  </div>`
  const phoneList = (groups) => groups.map((g) => `<section class="sl-group">${groupHead(g)}<div class="sl-card">${g.rows.map((r) => phoneRow({ ...r, group: g.group })).join('')}</div></section>`).join('')

  // ── banners, Needs you (removed), empty states ──────────────────────
  const banner = (lines) => `<div class="sl-banner">${lines.map((l) => `<span>${esc(l)}</span>`).join('')}</div>`
  const NEEDS_YOU = [
    { title: 'Ledger weekly digest', reason: 'Needs you', msg: 'Two PRs need a reviewer before the digest can go out.', meta: 'Mon 10:00 AM · build-box', open: true },
    { title: 'Ledger weekly digest', reason: 'Needs you', msg: 'Asked whether to include the draft incident report.', meta: 'Dec 7, 10:00 AM · build-box', open: true },
    { title: "Ledger: reconcile yesterday's invoices", reason: 'Failed', msg: 'Daemon restarted before the scheduled run completed', meta: '6:00 AM · lab-mini', open: false },
  ]
  const needsYouCard = `<section class="sl-needs"${change('removed')}><div class="sl-needs-label">Needs you</div><div class="sl-card">${NEEDS_YOU.map((n) => `<div class="sl-nrow">
    <div class="sl-nrow-text"><div class="sl-nrow-title"><span>${esc(n.title)}</span>${badge([n.reason, 'warn'])}</div><span class="sl-hint">${esc(n.msg)}</span><span class="sl-hint">${esc(n.meta)}</span></div>
    ${n.open ? '<span class="sl-btn sl-btn-sm">Open</span>' : ''}<span class="sl-btn sl-btn-sm is-ghost">Dismiss</span></div>`).join('')}</div></section>`
  const emptyAll = `<div class="sl-empty">${ic('calendar-clock')}<div class="sl-empty-text"><span>No active schedules</span><span class="sl-muted">Schedules run agents on a cadence.</span><span class="sl-link">See docs${ic('external-link')}</span></div><span class="sl-btn">${ic('plus')}New schedule</span></div>`
  const noMatch = (q) => `<div class="sl-empty is-search"${change('new')}>${ic('search')}<div class="sl-empty-text"><span>No schedules match “${esc(q)}”.</span></div><span class="sl-btn">Clear search</span></div>`

  const scroll = (inner) => `<div class="sl-scroll">${inner}</div>`

  // ── sheets (AdaptiveModalSheet: centred modal on desktop) ───────────
  const sheet = ({ title, subtitle, back = '', body, footer = '', inline = false }) => `${inline ? '' : '<div class="sl-scrim"></div>'}<div class="sl-modal${inline ? ' is-inline' : ''}" role="dialog">
    <div class="sl-modal-head">${back}<div class="sl-modal-titles"><b>${esc(title)}</b>${subtitle ? `<span>${esc(subtitle)}</span>` : ''}</div><span class="sl-modal-x">${ic('x')}</span></div>
    <div class="sl-modal-body">${body}</div>${footer ? `<div class="sl-modal-foot">${footer}</div>` : ''}
  </div>`

  // ── editor (A3) ─────────────────────────────────────────────────────
  // description: 'field' (a Description field under Name), 'prompt-hint' or 'summary-hint' (no field).
  const field = (label, control, { attr = '', hint = '' } = {}) => `<div class="sl-field"${attr}><label>${esc(label)}</label>${control}${hint}</div>`
  const input = (value, { placeholder = false, mono = false, multi = false } = {}) => `<div class="sl-input${placeholder ? ' is-placeholder' : ''}${mono ? ' is-mono' : ''}${multi ? ' is-multi' : ''}">${esc(value)}</div>`
  const select = (value, { lead = '', disabled = false } = {}) => `<div class="sl-input sl-sel${disabled ? ' is-disabled' : ''}">${lead}<span>${esc(value)}</span>${ic('chevron-down')}</div>`
  const editor = (s, { description = 'field' } = {}) => {
    const hint = description === 'prompt-hint'
      ? '<span class="sl-hint">The list shows the prompt’s first sentence.</span>'
      : description === 'summary-hint' ? '<span class="sl-hint">Summary is written when you save.</span>' : ''
    return `${field('Name', input(s.name || 'Optional', { placeholder: !s.name }))}
    ${description === 'field' ? field('Description', input(s.desc || 'One sentence on what it does', { placeholder: !s.desc }), { attr: change('new') }) : ''}
    ${field('Prompt', input(s.prompt, { multi: true }), { hint })}
    ${field('Host', select(s.host, { lead: '<i class="sl-dot"></i>', disabled: s.mode !== 'create' }))}
    ${field('Project', select(s.project, { lead: ic('folder') }))}
    ${field('Model', select('Claude Sonnet', { lead: ic('bot') }))}
    ${field('Thinking', select('Medium'))}
    ${field('Mode', select('Default mode'))}
    ${field('Isolation', select('Local', { lead: ic('folder') }))}
    <div class="sl-field sl-field-row"><label>Archive on finish</label><span class="sl-switch is-on"><i></i></span></div>
    ${field('Cadence', `<div class="sl-stack">${select(s.preset)}${input(s.cron, { mono: true })}<span class="sl-hint">${esc(s.preview)}</span></div>`)}
    ${field('Max runs', input('Unlimited', { placeholder: true }))}`
  }
  const editorFooter = (mode) => `<span class="sl-btn is-secondary">Cancel</span><span class="sl-btn is-primary">${mode === 'create' ? 'Create schedule' : 'Save changes'}</span>`

  return { desktop, phone, pane, filters, phoneFilters, list, group, phoneList, banner, needsYouCard, emptyAll, noMatch, scroll, sheet, badge, editor, editorFooter }
}

export function schedulesMockups(kit) {
  const { ic, esc, change } = kit
  const p = pieces(kit)
  const bg = pieces(kit.unmarked)
  const { desktop, phone, filters, phoneFilters, list, phoneList, banner, needsYouCard, emptyAll, noMatch, scroll } = p

  const ALL_HOSTS = ACTIVE
  const BUILD_BOX = pick(ACTIVE, (r) => r.host === 'build-box')
  const ledgerReconcile = ACTIVE[1].rows[0].name
  const matches = (q) => (r, g) => [r.name, r.prompt || '', g].some((t) => t.toLowerCase().includes(q))
  const FLAKE = ACTIVE.map((g) => ({ ...g, rows: g.rows.filter((r) => matches('flake')(r, g.group)) })).filter((g) => g.rows.length)

  const listPage = ({ groups = ALL_HOSTS, f = {}, before = '', o = {} } = {}) => desktop(`${filters(f)}${scroll(`${before}${list(groups, { hosts: f.hosts !== false, ...o })}`)}`)

  // Background behind a sheet: the proposed list, unmarked.
  const behind = (overlay, { tall = false } = {}) => bg.desktop(`${bg.filters()}${bg.scroll(bg.list(ALL_HOSTS))}`, { overlay, tall })

  // ── A2 runs ─────────────────────────────────────────────────────────
  const runRow = ({ when, took, status, tone, error }) => `<div class="sl-run"><div class="sl-run-text"><b>${esc(when)}</b><span class="sl-hint">${esc(took)}</span>${error ? `<span class="sl-err">${esc(error)}</span>` : ''}</div>${p.badge([status, tone])}${ic('chevron-right')}</div>`
  const DIGEST_RUNS = [
    { when: 'Mon, 10:00 AM', took: 'Took 6m 12s', status: 'Needs you', tone: 'warn' },
    { when: 'Dec 7, 10:00 AM', took: 'Took 4m 48s', status: 'Needs you', tone: 'warn' },
    { when: 'Nov 30, 10:00 AM', took: 'Took 5m 03s', status: 'Needs you', tone: 'warn' },
    { when: 'Nov 23, 10:00 AM', took: 'Took 3m 51s', status: 'Succeeded', tone: 'ok' },
    { when: 'Nov 16, 10:00 AM', took: 'Took 12s', status: 'Failed', tone: 'danger', error: 'Agent exited with code 1' },
    { when: 'Nov 9, 10:00 AM', took: 'Took 4m 20s', status: 'Succeeded', tone: 'ok' },
  ]
  const back = `<span class="sl-modal-back"${change('changed')}>${ic('arrow-left')}<span>Runs</span></span>`

  // ── A3 / Q6 editor fixtures ─────────────────────────────────────────
  const BUNDLE = { name: 'Orbit: weekly bundle size report', prompt: 'Build the production bundle, compare each chunk with last week’s numbers and post a table of the ten biggest changes.', host: 'lab-mini', project: 'orbit', preset: 'Custom', cron: '0 17 * * 5', preview: 'Fridays at 17:00' }
  const NEW_CI = { mode: 'create', name: 'Ledger main CI keeper', prompt: 'Unattended run, every 4h: keep ledger CI on main green. Rerun flaky tests once, fix obvious failures in a branch and merge low-risk fixes.', host: 'build-box', project: 'ledger', preset: 'Custom', cron: '0 */4 * * *', preview: 'Every 4 hours' }

  // ── Q6 comparison: one cell per option, kit.unmarked ────────────────
  const u = pieces(kit.unmarked)
  const ledgerAs = (letter) => {
    const rows = Q6_LEDGER.a.map((r, i) => (letter === 'a' ? r : { ...r, desc: Q6_LEDGER[letter][i] }))
    return u.pane(`<div class="sl-scroll">${u.list([{ group: 'ledger', rows }])}</div>`)
  }
  const creating = (description, desc) => u.pane(u.sheet({ title: 'New schedule', inline: true, body: u.editor({ ...NEW_CI, desc }, { description }), footer: u.editorFooter('create') }), { narrow: true })

  return {
    A1: {
      name: 'Schedules',
      states: [
        {
          id: 's1',
          caption: 'Three hosts: groups per project, full names with descriptions, Last run per row; the Needs you section is gone',
          html: listPage({ before: needsYouCard, o: { removed: true } }),
          notes: [
            'Needs you · 3 opens the newest waiting run’s agent; the other two stay in the sidebar and in Runs.',
            'Failed opens that run in Runs (A2). A row opens the editor (A3); ⋮ keeps Edit, Runs, Pause, Run now and Delete, as today.',
            'Groups sort A–Z; rows by next run, then Paused and Agent gone last. Search matches name, prompt and project.',
          ],
        },
        {
          id: 's2',
          caption: 'A run that failed before its agent started: Failed, with the reason in full under it',
          html: listPage({ o: { press: ledgerReconcile } }),
          notes: ['Pressing Failed opens that run in Runs (A2-s1). Failed clears at the next run.'],
        },
        {
          id: 's3',
          caption: 'A long name and description wrap; a routines-folder row shows its folder',
          html: listPage({ groups: pick(ACTIVE, (r) => ['orbit', 'ledger'].some((g) => r.folder.endsWith(g))) }),
          notes: ['Orbit main CI runs in ~/.local/share/routines/orbit, Orbit flake triage in ~/work/orbit: same folder name, one “orbit” group. Rows in the project folder show no folder.'],
        },
        {
          id: 's4',
          caption: 'Search “flake”: matching rows only, groups without a match hidden',
          html: listPage({ groups: FLAKE, f: { q: 'flake' }, o: { q: 'flake' } }),
          notes: ['Pantry: refresh seed data matches on its prompt (“retry flake-prone fixtures”).', 'Group counts show the matching rows.'],
        },
        {
          id: 's5',
          caption: 'Search finds nothing',
          html: desktop(`${filters({ q: 'zebra' })}${scroll(noMatch('zebra'))}`),
        },
        {
          id: 's6',
          caption: 'One host only: no host filter, no Host column',
          html: listPage({ groups: BUILD_BOX, f: { hosts: false } }),
        },
        {
          id: 's7',
          caption: 'One host still connecting, one failing: the banner above the list',
          html: listPage({ groups: BUILD_BOX, before: banner(['studio-mac: Still connecting', 'lab-mini: Could not load schedules']) }),
          notes: ['Each host’s rows appear when it loads. A host that refuses automation.manage also reads “Could not load schedules”.'],
        },
        {
          id: 's8',
          caption: 'lab-mini on an older version: its Last run shows the time only',
          html: listPage({ o: { old: ['lab-mini'] } }),
        },
        {
          id: 's9',
          caption: 'No schedules on any host: the empty state, as today',
          html: bg.desktop(`<div class="sl-centered">${bg.emptyAll}</div>`),
        },
        {
          id: 's10',
          caption: 'Ended tab: the same groups; Finished or Expired in place of Next run',
          html: listPage({ groups: ENDED, f: { tab: 'Ended' } }),
        },
        {
          id: 's11',
          caption: 'Phone 390: three-line rows (name, description, When · Last run · Next run), filters wrap',
          html: phone(`${phoneFilters()}<div class="sl-pscroll">${phoneList(ALL_HOSTS)}</div>`),
          notes: ['The phone row leaves out the host; the host filter narrows to one.'],
        },
      ],
    },
    A2: {
      name: 'Runs',
      states: [
        {
          id: 's1',
          caption: 'Opened from a row’s Failed: that run’s page, no agent, Back to the run list',
          html: behind(p.sheet({
            title: 'Today, 6:00 AM',
            subtitle: ledgerReconcile,
            back,
            body: `<div class="sl-runpage"${change('changed')}><div class="sl-runpage-meta">${p.badge(['Failed', 'danger'])}<span class="sl-hint">Took 2s</span></div><span class="sl-err">Daemon restarted before the scheduled run completed</span><span class="sl-hint">This run left no report.</span></div>`,
          })),
          notes: ['No Open agent: the run never started one. If the run is no longer in the history, the sheet opens on the run list.'],
        },
        {
          id: 's2',
          caption: 'The run list, as today',
          html: behind(p.sheet({ title: 'Runs', subtitle: 'Ledger weekly digest', body: `<div class="sl-card">${DIGEST_RUNS.map(runRow).join('')}</div>` })),
          notes: ['Opened from the row menu → Runs. A run opens its page; Open agent there goes to the run’s workspace.'],
        },
        {
          id: 's3',
          caption: 'No runs yet',
          html: behind(p.sheet({ title: 'Runs', subtitle: 'Release notes draft', body: '<div class="sl-msg">No runs yet</div>' })),
        },
      ],
    },
    A3: {
      name: 'Edit schedule',
      states: [
        {
          id: 's1',
          caption: 'The editor with a Description field under Name, empty on an existing schedule',
          html: behind(p.sheet({ title: 'Edit schedule', body: p.editor(BUNDLE), footer: p.editorFooter('edit') }), { tall: true }),
          notes: ['An agent that creates a schedule through MCP or the CLI writes the description.'],
        },
      ],
    },
    Q6: [
      {
        id: 's1',
        step: 'The owner scans the ledger group for the schedule that keeps main CI green.',
        cells: { a: ledgerAs('a'), b: ledgerAs('b'), c: ledgerAs('c') },
      },
      {
        id: 's2',
        step: 'They create a new schedule.',
        cells: {
          a: creating('field', 'Keeps ledger’s main CI green: fixes flaky tests and merges low-risk fixes.'),
          b: creating('prompt-hint'),
          c: creating('summary-hint'),
        },
      },
    ],
  }
}
