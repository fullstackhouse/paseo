// Shared .co- primitives for the continue-on-another-host mockups (C1 sheet, C2 card, E1 Fork menu).
// Anatomy follows packages/app/src/agent-stream (chat on a phone), components/assistant-fork-menu.tsx
// (footer + Fork menu popover) and the bottom sheet of docs/floating-panels.md. Light theme. Data is fictional.

export const CO_ICONS = {
  'chevron-left': '<path d="m15 18-6-6 6-6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'arrow-up': '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  'arrow-up-right': '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
  split: '<path d="M16 3h5v5"/><path d="M8 3H3v5"/><path d="M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3"/><path d="m15 9 6-6"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  ellipsis: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  'file-text': '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  server: '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
  bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
  loader: '<path d="M21 12a9 9 0 1 1-6.219-8.56"/>',
  'refresh-cw': '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  'git-fork': '<circle cx="12" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><path d="M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9"/><path d="M12 12v3"/>',
}

export function coPieces({ ic, esc, change }) {
  // ── phone frame: 390 × 844, scaled by --co-scale ────────────────────
  const phone = (inner) => `<div class="frame co-frame"><div class="co-phone">${inner}</div></div>`
  // Desktop window for the centred dialog: 600 wide, drawn at 0.65 of the phone zoom so it fits the same column.
  const desktop = (inner) => `<div class="frame co-frame co-frame-desktop"><div class="co-phone co-desk">${inner}</div></div>`

  // ── chat screen ─────────────────────────────────────────────────────
  const statusBar = `<div class="co-status"><span>9:41</span><span class="co-status-r"><i></i><i></i><i></i></span></div>`
  const header = ({ title, host }) => `<header class="co-head"><span class="co-head-btn">${ic('chevron-left')}</span>
    <div class="co-head-title"><b>${esc(title)}</b><span><i class="co-dot"></i>${esc(host)}</span></div>
    <span class="co-head-btn">${ic('ellipsis')}</span></header>`
  const composer = `<div class="co-composer"><div class="co-input"><span>Message the agent</span></div><span class="co-send">${ic('arrow-up')}</span></div>`
  const user = (text) => `<div class="co-user"><div>${esc(text)}</div></div>`
  const assistant = (text) => `<p class="co-asst">${esc(text)}</p>`
  const tool = (label) => `<div class="co-tool">${ic('file-text')}<span>${esc(label)}</span></div>`
  // Assistant turn footer: Copy and the Fork button; `menu` is the open Fork popover (anchored under Fork).
  const footer = (menu = '') => `<div class="co-foot"><span class="co-foot-btn">${ic('copy')}</span><span class="co-foot-btn${menu ? ' is-open' : ''}">${ic('split')}</span>${menu}</div>`
  const forkMenu = (items) => `<div class="co-menu" role="menu">${items
    .map((it) => `<div class="co-menu-item"${it.isNew ? change('new') : ''}>${ic(it.icon || 'split')}<span>${esc(it.label)}</span></div>`)
    .join('')}</div>`

  const chatScreen = ({ title = 'Shelfwise teardown', host = 'work-box', body, overlay = '', wide = false }) =>
    (wide ? desktop : phone)(`<div class="co-chat">${statusBar}${header({ title, host })}<div class="co-msgs">${body}</div>${composer}</div>${overlay}`)

  // ── bottom sheet / dialog ───────────────────────────────────────────
  const sheet = ({ title, content, actions }) => `<div class="co-scrim"></div><div class="co-sheet" role="dialog" aria-label="${esc(title)}">
    <i class="co-grab"></i><h2 class="co-sheet-title">${esc(title)}</h2><div class="co-sheet-body">${content}</div><div class="co-actions">${actions}</div></div>`
  const dialog = ({ title, content, actions }) => `<div class="co-scrim"></div><div class="co-dialog" role="dialog" aria-label="${esc(title)}">
    <h2 class="co-sheet-title">${esc(title)}</h2><div class="co-sheet-body">${content}</div><div class="co-actions">${actions}</div></div>`

  // ── fields ──────────────────────────────────────────────────────────
  const field = (label, control, { hint = '', tone = '' } = {}) => `<div class="co-field"><label>${esc(label)}</label>${control}${hint ? `<span class="co-hint${tone ? ` is-${tone}` : ''}">${esc(hint)}</span>` : ''}</div>`
  // select: lead = icon name or 'dot' / 'dot-off'; state = '' | 'placeholder' | 'disabled' | 'open' | 'error'
  const select = ({ value, lead, state = '' }) => {
    const l = lead === 'dot' ? '<i class="co-dot"></i>' : lead === 'dot-off' ? '<i class="co-dot is-off"></i>' : lead ? ic(lead) : ''
    return `<div class="co-select${state ? ` ${state.split(' ').map((x) => `is-${x}`).join(' ')}` : ''}">${l}<span class="co-select-val">${esc(value)}</span>${ic('chevron-down')}</div>`
  }
  const option = ({ label, hint = '', dot, selected = false, disabled = false }) => `<div class="co-opt${selected ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}">
    ${dot ? `<i class="co-dot${dot === 'off' ? ' is-off' : ''}"></i>` : ''}<span class="co-opt-name">${esc(label)}</span>${hint ? `<span class="co-opt-hint">${esc(hint)}</span>` : ''}${selected ? ic('check') : ''}</div>`
  const optionList = (opts) => `<div class="co-options">${opts.map(option).join('')}</div>`
  const segmented = (items, active) => `<div class="co-seg">${items.map((i) => `<span class="${i === active ? 'is-active' : ''}">${esc(i)}</span>`).join('')}</div>`

  // Context box: "From <host>" label, scrolling editable text, character count (tone: '' | 'warn' | 'over').
  const contextBox = ({ from, text, count, tone = '' }) => `<div class="co-field co-ctx"><label>From ${esc(from)}</label>
    <div class="co-box">${text.map((p) => `<p>${esc(p)}</p>`).join('')}</div>
    <span class="co-count${tone ? ` is-${tone}` : ''}">${esc(count)} / 20,000</span></div>`

  // ── buttons, banners, toast ─────────────────────────────────────────
  const button = (label, { kind = 'primary', disabled = false, loading = false, icon = '' } = {}) =>
    `<span class="co-btn co-btn-${kind}${disabled ? ' is-disabled' : ''}">${loading ? `<i class="co-spin">${ic('loader')}</i>` : icon ? ic(icon) : ''}${esc(label)}</span>`
  const banner = (text, { tone = 'error', action = '' } = {}) => `<div class="co-banner is-${tone}">${ic(tone === 'error' ? 'alert-circle' : 'info')}<span>${esc(text)}</span>${action}</div>`
  const toast = (text, { action = '', icon = 'alert-circle' } = {}) => `<div class="co-toast">${ic(icon)}<span>${esc(text)}</span>${action ? `<b>${esc(action)}</b>` : ''}</div>`

  // ── suggestion card in the chat (C2) ────────────────────────────────
  // state: 'open' | 'started' | 'declined' | 'noHost' | 'oldApp'
  const suggestionCard = ({ state = 'open', briefing = [], expanded = false, host = 'MacBook' }) => {
    const lines = `<div class="co-brief${expanded ? ' is-open' : ''}">${briefing.map((l) => `<p>${esc(l)}</p>`).join('')}</div>`
    const toggle = `<span class="co-link">${expanded ? 'Show less' : 'Show all'}</span>`
    if (state === 'started') {
      return `<div class="co-card is-done"><div class="co-card-head">${ic('check-circle')}<b>Started on ${esc(host)}</b></div>
        <div class="co-card-actions">${button('Open', { kind: 'outline', icon: 'arrow-up-right' })}</div></div>`
    }
    if (state === 'declined') {
      return `<div class="co-card is-done"><div class="co-card-head">${ic('git-fork')}<b>Not moved</b></div></div>`
    }
    const head = `<div class="co-card-head">${ic('git-fork')}<div><b>Continue on another host</b>${state === 'noHost' ? '' : `<span class="co-card-sub">Suggested: ${esc(host)}</span>`}</div></div>`
    if (state === 'noHost') {
      return `<div class="co-card is-waiting">${head}${lines}<p class="co-card-note">Add another host in Settings → Hosts to continue there</p>
        <div class="co-card-actions">${button('Not now', { kind: 'outline' })}</div></div>`
    }
    if (state === 'oldApp') {
      return `<div class="co-card is-waiting">${head}${lines}${toggle}<p class="co-card-note">Update Paseo to start agents on another host</p>
        <div class="co-card-actions">${button('Continue on another host', { disabled: true })}${button('Not now', { kind: 'outline' })}</div></div>`
    }
    return `<div class="co-card is-waiting">${head}${lines}${toggle}
      <div class="co-card-actions">${button('Continue on another host')}${button('Not now', { kind: 'outline' })}</div></div>`
  }

  return { phone, desktop, chatScreen, user, assistant, tool, footer, forkMenu, sheet, dialog, field, select, option, optionList, segmented, contextBox, button, banner, toast, suggestionCard }
}
