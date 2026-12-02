// Shared .hl- primitives for the host load mockups (L1 Load page, E1 About, E4 Hosts menu).
// Anatomy follows packages/app/src/screens/settings (settings shell, cards, rows), the Load and About sections,
// components/sidebar and components/hosts/host-picker.tsx. Light theme. Data is fictional.

export const HL_ICONS = {
  'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  'arrow-up': '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  'arrow-down': '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  activity: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
  gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  palette: '<circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
  'panel-left': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  code: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
  files: '<path d="M20 7h-3a2 2 0 0 1-2-2V2"/><path d="M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z"/><path d="M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8"/>',
  keyboard: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
  bell: '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  server: '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  'folder-plus': '<path d="M12 10v6"/><path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  phone: '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
  bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
  tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5"/>',
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
  layout: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/>',
  plug: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
  box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
  circle: '<circle cx="12" cy="12" r="10"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  'calendar-clock': '<path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h5"/><path d="M17.5 17.5 16 16.3V14"/><circle cx="16" cy="16" r="6"/>',
  sliders: '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
}

export const toneOf = (pct) => (pct >= 90 ? 'danger' : pct >= 80 ? 'warn' : 'ok')

export function hlPieces({ ic, esc, change }) {
  // ── meters ──────────────────────────────────────────────────────────
  // Load page meters are always coloured; inline meters (E1) stay grey below 80%.
  const bar = (pct, inline = false) => {
    const t = toneOf(pct)
    const cls = inline && t === 'ok' ? 'grey' : t
    return `<span class="hl-bar"><i class="hl-t-${cls}" style="width:${pct}%"></i></span>`
  }
  const meterRow = ({ label, pct, sub }) => `<div class="hl-mrow">
    <div class="hl-mrow-top"><span>${esc(label)}</span><span>${pct}%</span></div>${bar(pct)}
    ${sub ? `<div class="hl-mrow-sub">${esc(sub)}</div>` : ''}</div>`
  const inlineMeter = (label, pct) => `<span class="hl-im"><span class="hl-im-label">${esc(label)}</span>${bar(pct, true)}<span class="hl-im-pct">${pct}%</span></span>`

  // ── settings window ─────────────────────────────────────────────────
  const APP = [['General', 'settings'], ['Appearance', 'palette'], ['Sidebar', 'panel-left'], ['Chat', 'message'], ['Terminal', 'terminal'], ['Browser', 'globe'], ['Editor', 'code'], ['Files', 'files'], ['Shortcuts', 'keyboard'], ['Integrations', 'plug'], ['Notifications', 'bell'], ['Permissions', 'shield'], ['Diagnostics', 'activity'], ['About', 'info']]
  const HOST = [['Overview', 'server'], ['Projects', 'folder'], ['Connections', 'link'], ['Pair device', 'phone'], ['Agents', 'bot'], ['Metadata', 'tag'], ['Voice', 'mic'], ['Workspaces', 'layout'], ['Providers', 'plug'], ['Usage', 'gauge'], ['Load', 'activity'], ['Terminals', 'terminal'], ['Plugins', 'box']]
  const navItem = ([label, icon], active) => `<div class="hl-nav-item${label === active ? ' is-active' : ''}">${ic(icon)}<span>${label}</span></div>`
  const settingsWindow = ({ active, host = 'studio-mac', content }) => `<div class="frame hl-frame"><div class="hl-win hl-settings">
    <aside class="hl-snav">
      <div class="hl-back">${ic('arrow-left')}<span>Back</span></div>
      <div class="hl-search">${ic('search')}<span>Search settings</span></div>
      <div class="hl-group">App</div>
      ${APP.map((i) => navItem(i, active)).join('')}
      <div class="hl-group">Host</div>
      <div class="hl-host"><i class="hl-dot"></i><span>${esc(host)}</span>${ic('chevron-down')}</div>
      ${HOST.map((i) => navItem(i, active)).join('')}
    </aside>
    <main class="hl-content">${content}</main>
  </div></div>`

  const pageTitle = (t) => `<h1 class="hl-title">${esc(t)}</h1>`
  const section = (title, body, { info = false, attr = '' } = {}) => `<section class="hl-section"${attr}><div class="hl-label">${esc(title)}${info ? ic('info') : ''}</div>${body}</section>`
  const card = (inner, cls = '') => `<div class="hl-card ${cls}">${inner}</div>`

  // ── Hosts menu (E4): sidebar plus the popover over its footer ───────
  const NAV = [['plus', 'New workspace'], ['history', 'History'], ['search', 'Search'], ['calendar-clock', 'Schedules']]
  const tone = (pct) => ({ ok: '', warn: ' hl-t-text-warn', danger: ' hl-t-text-danger' })[toneOf(pct)]
  const figures = (h) => `<span class="hl-hm-load"${change('new')}><span>CPU</span><b class="${tone(h.cpu)}">${h.cpu}%</b><span>RAM</span><b class="${tone(h.ram)}">${h.ram}%</b></span>`
  const hostItem = (h, i) => `<div class="hl-hm-row${i === 0 ? ' is-active' : ''}">
    <i class="hl-dot${h.state === 'offline' ? ' is-off' : ''}"></i><span class="hl-hm-name">${esc(h.name)}</span><span class="hl-hm-addr">${esc(h.address)}</span>
    ${h.state ? '' : figures(h)}<span class="hl-hm-gear">${ic('settings')}</span></div>`
  const hostsMenu = (hosts) => `<div class="frame hl-frame hl-frame-menu"><div class="hl-win hl-menuwin">
    <div class="hl-side">
      <div class="hl-chrome"><i></i><i></i><i></i><span>${ic('panel-left')}</span></div>
      <nav class="hl-side-nav">${NAV.map(([i, l]) => `<div class="hl-side-row">${ic(i)}<span>${l}</span></div>`).join('')}</nav>
      <div class="hl-side-head"><span>Workspaces</span>${ic('sliders')}</div>
      <div class="hl-proj"><span class="hl-avatar">C</span><span>checkout-redesign</span></div>
      <div class="hl-ws is-active"><i class="hl-wsdot"></i><span class="hl-ws-title">flaky-e2e</span><span class="hl-ws-time">5m</span></div>
      <div class="hl-ws"><i class="hl-wsdot"></i><span class="hl-ws-title">docs-refresh</span><span class="hl-ws-time">2h</span></div>
      <div class="hl-spacer"></div>
      <div class="hl-foot-icons"><span>${ic('folder-plus')}${ic('gauge')}<b class="is-on">${ic('server')}</b></span><span>${ic('help')}${ic('settings')}</span></div>
    </div>
    <div class="hl-hm">${hosts.map(hostItem).join('')}<div class="hl-hm-row hl-hm-add">${ic('plus')}<span>Add host</span></div></div>
  </div></div>`

  return { bar, meterRow, inlineMeter, settingsWindow, pageTitle, section, card, hostsMenu }
}
