// Mockup states for area L (Load page) and area E (About, sidebar footer, Settings → Sidebar).
// L1 is New: no marks. E1–E3 are Changed: only the new Host load card, footer row and settings row are marked.
// Primitives in mockups-shared.mjs.
import { hlPieces } from './mockups-shared.mjs'

export function loadStates(kit) {
  const { ic, esc, change } = kit
  const { bar, meterRow, inlineMeter, settingsWindow, pageTitle, section, card, sidebar } = hlPieces(kit)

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
  const loadPage = ({ cpu = 20, mem = 52, disks = [disk()], rows = WS, workspaces = true }) => settingsWindow({
    active: 'Load',
    content: `${pageTitle('Load')}${resources([
      { label: 'CPU', pct: cpu, sub: CPU_SUB },
      { label: 'Memory', pct: mem, sub: '67 GB of 128 GB' },
      ...disks,
    ])}${workspaces ? section('Workspaces', table(rows), { info: true }) : ''}`,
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
  ]

  // ── E1 ──────────────────────────────────────────────────────────────
  const HOSTS = [
    { name: 'studio-mac', version: 'v0.17.1', cpu: 18, ram: 52, disk: 63 },
    { name: 'build-box', version: 'v0.17.1', cpu: 94, ram: 88, disk: 71 },
  ]
  const hostRow = (h, first) => {
    const body = h.state === 'offline' ? '<span class="hl-hint">Host is offline</span>'
      : h.state === 'old' ? '<span class="hl-hint">Update this host to see its load</span>'
        : `<div class="hl-hl-meters">${inlineMeter('CPU', h.cpu)}${inlineMeter('RAM', h.ram)}${inlineMeter('Disk', h.disk)}</div>`
    return `<div class="hl-hrow${first ? '' : ' hl-bt'}"><div class="hl-hname">${esc(h.name)}</div>${body}</div>`
  }
  const about = (hosts) => settingsWindow({
    active: 'About',
    content: `${pageTitle('About')}${section('About', card(`
      <div class="hl-srow"><div><b>App version</b><small>This device</small></div><span class="hl-val">v0.17.1</span></div>
      <div class="hl-srow hl-bt"><div><b>What's new</b><small>Release notes for every version</small></div></div>
      <div class="hl-srow hl-bt"><div><b>App updates</b><small>App is up to date.</small></div><span class="hl-btns"><i>Check</i><i class="is-primary">Update</i></span></div>`, 'hl-rows'))}
    ${section('Host load', card(hosts.map(hostRow).join(''), 'hl-rows'), { attr: change('new') })}
    ${section('Connected hosts', card(hosts.map((h, i) => `<div class="hl-srow${i ? ' hl-bt' : ''}"><b>${esc(h.name)}</b><span class="hl-val">${h.version}</span></div>`).join(''), 'hl-rows'))}`,
  })
  const E1 = [
    { id: 's1', caption: 'Two hosts, one overloaded', html: about(HOSTS), notes: ['Each row links to that host’s Load page.'] },
    { id: 's2', caption: 'One host offline', html: about([HOSTS[0], { ...HOSTS[1], state: 'offline' }]) },
    { id: 's3', caption: 'One host on an old version', html: about([HOSTS[0], { ...HOSTS[1], state: 'old', version: 'v0.15.0' }]) },
  ]

  // ── E2 ──────────────────────────────────────────────────────────────
  const E2 = [
    { id: 's1', caption: 'Normal — CPU and RAM on one line', html: sidebar({ cpu: 24, ram: 53 }), notes: ['Clicking the row opens that host’s Load page. When the active host goes offline the row switches to the next connected host that reports load, or disappears.'] },
    { id: 's2', caption: 'CPU in warning', html: sidebar({ cpu: 83, ram: 53 }) },
    { id: 's3', caption: 'CPU in danger', html: sidebar({ cpu: 94, ram: 53 }) },
    { id: 's4', caption: 'Together with the Usage row', html: sidebar({ cpu: 24, ram: 53, usage: true }) },
  ]

  // ── E3 ──────────────────────────────────────────────────────────────
  const sw = (on) => `<span class="hl-switch${on ? ' is-on' : ''}"><i></i></span>`
  const navRow = ({ icon, label, on, attr = '' }, i, n) => `<div class="hl-srow${i ? ' hl-bt' : ''}"${attr}>
    <div class="hl-rowmain">${ic(icon)}<b>${esc(label)}</b></div>
    <div class="hl-rowact"><span class="hl-ib${i === 0 ? ' is-off' : ''}">${ic('arrow-up')}</span><span class="hl-ib${i === n - 1 ? ' is-off' : ''}">${ic('arrow-down')}</span>${sw(on)}</div></div>`
  const navCard = (title, rows) => section(title, card(rows.map((r, i) => navRow(r, i, rows.length)).join(''), 'hl-rows'))
  const sidebarSettings = (hostLoadOn) => settingsWindow({
    active: 'Sidebar',
    content: `${pageTitle('Sidebar')}${navCard('Header', [
      { icon: 'plus', label: 'New workspace', on: true },
      { icon: 'history', label: 'History', on: true },
      { icon: 'search', label: 'Search', on: true },
      { icon: 'calendar-clock', label: 'Schedules', on: true },
    ])}${navCard('Footer', [
      { icon: 'gauge', label: 'Usage', on: false },
      { icon: 'activity', label: 'Host load', on: hostLoadOn, attr: change('new') },
      { icon: 'box', label: 'Reviews', on: true },
    ])}`,
  })
  const E3 = [
    { id: 's1', caption: 'Default — Host load shown after Usage', html: sidebarSettings(true) },
    { id: 's2', caption: 'Host load hidden', html: sidebarSettings(false), notes: ['Hiding is per device.'] },
  ]

  return { L1, E1, E2, E3 }
}
