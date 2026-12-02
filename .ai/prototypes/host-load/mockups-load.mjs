// Mockup states for area L (Load page) and area E (About, Hosts menu). E2 and E3 are retired (map decision 5).
// L1 is New: no marks. E1 and E4 are Changed: only the new meters and figures are marked.
// Primitives in mockups-shared.mjs.
import { hlPieces } from './mockups-shared.mjs'

export function loadStates(kit) {
  const { esc, change } = kit
  const { meterRow, inlineMeter, settingsWindow, pageTitle, section, card, hostsMenu } = hlPieces(kit)

  // ── L1 ──────────────────────────────────────────────────────────────
  const CPU_SUB = 'Cores: 18 · Load average 7.27 / 11.49 / 9.32'
  const DISK_SUB = '2.3 TB of 3.6 TB · 1.3 TB free'
  const disk = (extra = {}) => ({ label: 'Disk', pct: 63, sub: DISK_SUB, ...extra })
  const WS = [
    { name: 'checkout-redesign', cpu: 38, mem: '1.4 GB', procs: 6, agents: 2 },
    { name: 'docs-refresh', cpu: 12, mem: '420 MB', procs: 3, agents: 1 },
    { name: 'Paseo', cpu: 1, mem: '624 MB', procs: 2, agents: 0 },
    { name: 'Other', cpu: 1, mem: '787 MB', procs: 7, agents: 0 },
  ]
  const table = (rows) => card(`<div class="hl-tr hl-th"><span>Name</span><span>CPU</span><span>Memory</span><span>Procs</span><span>Agents</span></div>${rows
    .map((r) => `<div class="hl-tr"><span>${esc(r.name)}</span><span>${r.cpu}%</span><span>${esc(r.mem)}</span><span>${r.procs}</span><span>${r.agents}</span></div>`)
    .join('')}`, 'hl-rows')
  const resources = (rows) => section('Resources', card(rows.map(meterRow).join(''), 'hl-rows'))
  // Last hour: one reading every 30 s over a fixed one-hour window ending at 15:00 (x = minutes, 0–60).
  // The laptop slept 47–53 min, so both lines break there; CPU is busy 18–30 min.
  const wave = (i, a, b) => Math.sin(i * a) * b
  const SLEPT = (m) => m > 47 && m < 53
  const series = (fn) => Array.from({ length: 121 }, (_, i) => i / 2).map((m) => (SLEPT(m) ? null : { m, v: fn(m, m * 2) }))
  const CPU_H = series((m, i) => {
    if (Math.abs(m - 44) < 0.01) return 31
    const busy = m >= 18 && m <= 30 ? 62 + wave(i, 1.7, 14) + wave(i, 0.6, 9) : 0
    return Math.round(Math.max(2, Math.min(99, 12 + busy + wave(i, 2.3, 4) + wave(i, 0.9, 3))))
  })
  const MEM_H = series((m, i) => Math.round(44 + m * 0.07 + (m >= 18 && m <= 32 ? 6 : 0) + wave(i, 0.4, 1)))
  const at = (h, m) => h.find((r) => r && r.m === m)
  const clock = (m) => `14:${String(m).padStart(2, '0')}`
  const W = 360
  const X = (m) => ((m / 60) * W).toFixed(1)
  const Y = (v) => (56 - (v / 100) * 56).toFixed(1)
  const runs = (h) => h.reduce((acc, r) => { if (!r) acc.push([]); else acc[acc.length - 1].push(r); return acc }, [[]]).filter((r) => r.length > 1)
  const plot = (h, hover) => {
    const segs = runs(h)
    const line = segs.map((r) => `M${r.map((p) => `${X(p.m)},${Y(p.v)}`).join('L')}`).join('')
    const fill = segs.map((r) => `M${X(r[0].m)},56L${r.map((p) => `${X(p.m)},${Y(p.v)}`).join('L')}L${X(r[r.length - 1].m)},56Z`).join('')
    const hp = hover !== undefined ? at(h, hover) : null
    return `<div class="hl-plot"><svg viewBox="0 0 ${W} 56" preserveAspectRatio="none">
      <line class="hl-plot-rule" x1="0" x2="${W}" y1="0.5" y2="0.5"/><line class="hl-plot-rule" x1="0" x2="${W}" y1="55.5" y2="55.5"/>
      <path class="hl-plot-fill" d="${fill}"/><path class="hl-plot-line" d="${line}"/>
      ${hp ? `<line class="hl-plot-rule" x1="${X(hp.m)}" x2="${X(hp.m)}" y1="0" y2="56"/>` : ''}</svg>
      ${hp ? `<i class="hl-plot-dot" style="left:${(hp.m / 60) * 100}%;top:${56 - (hp.v / 100) * 56}px"></i>` : ''}</div>`
  }
  const latest = (h) => h.filter(Boolean).at(-1).v
  const chart = (label, h, hover) => `<div class="hl-chart"><div class="hl-mrow-top"><span>${label}</span><span>${hover !== undefined ? `${clock(hover)} · ${at(h, hover).v}%` : `${latest(h)}%`}</span></div>${plot(h, hover)}</div>`
  const lastHour = ({ hover, collecting = false } = {}) => section('Last hour', card(collecting
    ? '<div class="hl-msg">Collecting readings, one every 10 s</div>'
    : `${chart('CPU', CPU_H, hover)}<div class="hl-chart-div"></div>${chart('Memory', MEM_H)}<div class="hl-axis"><span>1 h ago</span><span>Now</span></div>`))

  const loadPage = ({ cpu = 20, mem = 52, disks = [disk()], rows = WS, workspaces = true, history }) => settingsWindow({
    active: 'Load',
    content: `${pageTitle('Load')}${resources([
      { label: 'CPU', pct: cpu, sub: CPU_SUB },
      { label: 'Memory', pct: mem, sub: '67 GB of 128 GB' },
      ...disks,
    ])}${history ? lastHour(history) : ''}${workspaces ? section('Workspaces', table(rows), { info: true }) : ''}`,
  })
  const loadMessage = (text, sub = '') => settingsWindow({
    active: 'Load',
    content: `${pageTitle('Load')}${card(`<div class="hl-msg">${esc(text)}${sub ? `<span>${esc(sub)}</span>` : ''}</div>`)}`,
  })

  const L1 = [
    { id: 's1', caption: 'Normal load — three meters, workspaces by CPU', html: loadPage({}), notes: ['Clicking a workspace row opens that workspace; Paseo and Other are not tappable.'] },
    {
      id: 's2',
      caption: 'One workspace busy — CPU in danger, memory in warning',
      html: loadPage({ cpu: 94, mem: 83, rows: [{ name: 'flaky-e2e', cpu: 1520, mem: '9.8 GB', procs: 41, agents: 3 }, ...WS] }),
    },
    {
      id: 's3',
      caption: 'Several disks — one row per disk, labelled by path',
      html: loadPage({ disks: [{ label: '/', pct: 63, sub: DISK_SUB }, { label: '/mnt/builds', pct: 91, sub: '1.8 TB of 2 TB · 180 GB free' }] }),
    },
    { id: 's4', caption: 'Quiet host — only the Paseo row', html: loadPage({ cpu: 3, mem: 41, rows: [WS[2]] }) },
    { id: 's5', caption: 'First load', html: loadMessage('Loading...') },
    { id: 's6', caption: 'Host is offline', html: loadMessage('Host is offline') },
    { id: 's7', caption: 'Old host', html: loadMessage('Update this host to see its load') },
    { id: 's8', caption: 'Host could not read its load', html: loadMessage('Unable to read host load', 'ps exited with code 1') },
    { id: 's9', caption: 'Windows host — Resources only', html: loadPage({ workspaces: false }) },
    { id: 's10', caption: 'Last hour — a busy stretch on CPU and a gap where the laptop slept', html: loadPage({ cpu: latest(CPU_H), mem: latest(MEM_H), history: {} }), notes: ['Readings missing or more than 30 s apart break the line; it never bridges the gap.'] },
    { id: 's11', caption: 'Last hour — CPU chart hovered: crosshair, dot, time and value', html: loadPage({ cpu: latest(CPU_H), mem: latest(MEM_H), history: { hover: 44 } }) },
    { id: 's12', caption: 'Last hour — collecting on a freshly started host', html: loadPage({ cpu: 9, mem: 47, history: { collecting: true } }) },
  ]

  // ── E1 ──────────────────────────────────────────────────────────────
  // Connected hosts rows carry the meters; the whole row is pressable and opens the host's Load page.
  const HOSTS = [
    { name: 'studio-mac', version: 'v0.17.1', cpu: 13, ram: 47, disk: 68 },
    { name: 'build-box', version: 'v0.17.1', cpu: 94, ram: 88, disk: 71 },
  ]
  const hostRow = (h, i) => {
    const below = h.state === 'offline' ? ''
      : h.state === 'old' ? `<span class="hl-hint"${change('new')}>Update this host to see its load</span>`
        : `<div class="hl-hl-meters"${change('new')}>${inlineMeter('CPU', h.cpu)}${inlineMeter('RAM', h.ram)}${inlineMeter('Disk', h.disk)}</div>`
    const value = h.state === 'offline' ? 'Offline' : h.version
    return `<div class="hl-srow hl-hrow-press${i ? ' hl-bt' : ''}${h.hover ? ' is-hover' : ''}"><div class="hl-hrow"><div class="hl-hname">${esc(h.name)}</div>${below}</div><span class="hl-val">${esc(value)}</span></div>`
  }
  const about = (hosts) => settingsWindow({
    active: 'About',
    content: `${pageTitle('About')}${section('About', card(`
      <div class="hl-srow"><div><b>App version</b><small>This device</small></div><span class="hl-val">v0.17.1</span></div>
      <div class="hl-srow hl-bt"><div><b>What's new</b><small>Release notes for every version</small></div></div>
      <div class="hl-srow hl-bt"><div><b>App updates</b><small>App is up to date.</small></div><span class="hl-btns"><i>Check</i><i class="is-primary">Update</i></span></div>`, 'hl-rows'))}
    ${section('Connected hosts', card(hosts.map(hostRow).join(''), 'hl-rows'))}`,
  })
  const E1 = [
    { id: 's1', caption: 'Two hosts, one overloaded — the hovered row opens its Load page', html: about([{ ...HOSTS[0], hover: true }, HOSTS[1]]), notes: ['The whole row is pressable and highlights on hover.'] },
    { id: 's2', caption: 'One host offline — no meters', html: about([HOSTS[0], { ...HOSTS[1], state: 'offline' }]) },
    { id: 's3', caption: 'One host on an old version', html: about([HOSTS[0], { ...HOSTS[1], state: 'old', version: 'v0.15.0' }]) },
  ]

  // ── E4 ──────────────────────────────────────────────────────────────
  const E4_HOSTS = [
    { name: 'studio-mac', address: 'localhost:6767', cpu: 11, ram: 47 },
    { name: 'build-box', address: 'build-box.lan:6767', cpu: 34, ram: 62 },
  ]
  const E4 = [
    { id: 's1', caption: 'Normal — CPU and RAM per host', html: hostsMenu(E4_HOSTS), notes: ['Clicking a row switches host; the gear opens that host’s settings, where Load is a section.'] },
    { id: 's2', caption: 'One host with CPU in danger', html: hostsMenu([E4_HOSTS[0], { ...E4_HOSTS[1], cpu: 94, ram: 83 }]) },
    { id: 's3', caption: 'One host offline, one too old — no figures', html: hostsMenu([E4_HOSTS[0], { ...E4_HOSTS[1], state: 'offline' }, { name: 'old-mini', address: 'old-mini.lan:6767', state: 'old' }]) },
  ]

  return { L1, E1, E4 }
}
