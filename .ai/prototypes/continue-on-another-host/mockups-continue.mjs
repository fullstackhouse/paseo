// Mockup states for area C (Continue on another host) and area E (Fork menu), plus the comparison rows of Q1 and Q2.
// C1 and C2 are New: no marks. E1 is Changed: only the new "Fork on another host…" item is marked.
// Primitives in mockups-shared.mjs. Views draw the proposal: Q1 = open the new agent, Q2 = nothing preselected.
import { coPieces } from './mockups-shared.mjs'

const BRIEFING = [
  'Shelfwise competitor teardown.',
  'Sign up for the Shelfwise trial in a browser, then walk checkout, inventory and returns. Screenshot every step.',
  'Note which features sit behind the paid plan. Write findings to docs/shelfwise-teardown.md.',
]
const HISTORY = [
  'User: Why does the nightly sync stall after 02:00?',
  'Claude: The worker holds the queue lock while it rebuilds the search index. On this laptop that takes about 40 minutes.',
  'User: Can we replay it against an index build on the GPU?',
  'Claude: Not from here. The studio-pc has the GPU, so the replay has to run there.',
]
const AGENT = 'Claude · Opus 5.5'

function renderers(kit) {
  const P = coPieces(kit)
  const { chatScreen, user, assistant, tool, footer, forkMenu, sheet, dialog, field, select, optionList, segmented, contextBox, button, banner, toast, suggestionCard } = P

  // ── chats behind the sheet ──────────────────────────────────────────
  const intro = `${user('Map how Shelfwise handles returns and what the free trial includes.')}${assistant('Their public docs cover pricing and the returns policy. Checkout and inventory need a signed-in trial, and the sign-up only works from a browser session on the MacBook.')}${tool('Read docs/competitors.md')}`
  const suggestionChat = (card, extra = {}) => chatScreen({ body: `${intro}${assistant('I can brief a new agent to do that there.')}${card}`, ...extra })
  const forkTurn = (menu = '') => `${user('Why does the nightly sync stall after 02:00?')}${tool('Read worker/sync.ts')}${assistant('The worker holds the queue lock while it rebuilds the search index, which takes about 40 minutes on this host.')}${footer(menu)}${user('Can we replay it against an index build on the GPU?')}${assistant('Not from here. The studio-pc has the GPU, so the replay has to run there.')}`
  const forkChat = (extra = {}) => chatScreen({ title: 'Nightly sync', host: 'MacBook', body: forkTurn(), ...extra })

  // ── C1: the sheet ───────────────────────────────────────────────────
  // o.host / o.project: { value, lead?, state?, hint?, tone? }; o.popover: option list over a field.
  const form = (o = {}) => {
    const host = o.host || { value: 'MacBook', lead: 'dot' }
    const project = o.project || { value: 'shop-api', lead: 'folder' }
    const pop = (name) => (o.popover && o.popover.field === name ? `<div class="co-pop">${optionList(o.popover.options)}</div>` : '')
    const withPop = (name, html) => `<div class="co-has-pop">${html}${pop(name)}</div>`
    const ctx = o.ctx || { from: 'work-box', text: BRIEFING, count: '338' }
    return `${o.banner || ''}
      ${withPop('host', field('Host', select(host), { hint: host.hint, tone: host.tone }))}
      ${withPop('project', field('Project', select(project), { hint: project.hint, tone: project.tone }))}
      ${field('Where', segmented(['New worktree', 'Main checkout'], o.where || 'New worktree'))}
      ${field('Agent', select({ value: o.agent || AGENT, lead: 'bot', state: o.locked ? 'disabled' : '' }))}
      ${contextBox(ctx)}`
  }
  const actions = ({ disabled = false, loading = false } = {}) => `${button('Cancel', { kind: 'outline', disabled: loading })}${button('Start agent', { disabled, loading })}`
  const TITLE = 'Continue on another host'
  const c1 = ({ chat, wide = false, form: f, act }) => chat({ wide, overlay: (wide ? dialog : sheet)({ title: TITLE, content: f, actions: act || actions() }) })
  const c1Suggestion = (o = {}) => c1({ chat: (x) => suggestionChat(suggestionCard({ state: 'open', briefing: BRIEFING }), x), ...o })
  const c1Fork = (o = {}) => c1({ chat: (x) => forkChat(x), ...o })

  const FORK_CTX = { from: 'MacBook', text: HISTORY, count: '18,640', tone: 'warn' }
  const FORK_FORM = { host: { value: 'studio-pc', lead: 'dot' }, ctx: FORK_CTX }
  const HOST_LIST = [
    { label: 'MacBook', dot: 'on', selected: true },
    { label: 'studio-pc', hint: 'Offline', dot: 'off', disabled: true },
  ]
  const BAD_PROJECT = { value: 'Choose a project', lead: 'folder', state: 'placeholder' }

  const C1 = [
    { id: 's1', caption: 'Ready from a suggestion — host, project and agent preselected', html: c1Suggestion({ form: form() }), notes: ['Host is the one the agent suggested; Project is the one with the same git remote as the work-box workspace. Mode is the MacBook’s default and has no field.'] },
    { id: 's2', caption: 'From Fork — the chat history is the context, count near the cap', html: c1Fork({ form: form(FORK_FORM) }), notes: ['The context box scrolls and is editable; the new agent gets exactly what it holds.'] },
    { id: 's3', caption: 'Host picker open — an offline host is disabled', html: c1Suggestion({ form: form({ popover: { field: 'host', options: HOST_LIST } }) }), notes: ['The list never includes work-box, the source host. The last host picked from this source is preselected on the next open.'] },
    { id: 's4', caption: 'No project matched — Project asks you to choose, Start agent disabled', html: c1Suggestion({ form: form({ project: BAD_PROJECT }), act: actions({ disabled: true }) }) },
    { id: 's5', caption: 'Destination has no projects — nothing to pick, Start agent disabled', html: c1Suggestion({ form: form({ project: { value: 'No projects', lead: 'folder', state: 'disabled', hint: 'Add a project on MacBook first' } }), act: actions({ disabled: true }) }), notes: ['This is also the “host without projects” edge case.'] },
    { id: 's6', caption: 'Starting — fields locked, Start agent shows progress', html: c1Suggestion({ form: form({ locked: true }), act: actions({ loading: true }) }), notes: ['The request id is derived from the source, so a retry can’t start two agents. On success the app opens the new agent.'] },
    { id: 's7', caption: 'Failed — reason shown, sheet stays open with your edits', html: c1Suggestion({ form: form({ banner: banner("Couldn't start the agent on MacBook: project folder not found"), ctx: { from: 'work-box', text: [...BRIEFING, 'Also check their returns policy.'], count: '369' } }) }) },
    {
      id: 's8',
      caption: 'Unknown outcome — the connection dropped mid-start',
      html: c1Suggestion({ form: form({ banner: banner("MacBook didn't answer. It may have started.", { tone: 'warn', action: `<span class="co-link">Check again</span>` }) }) }),
      notes: ['Check again repeats the start with the same request id; it never creates a second agent.'],
    },
    { id: 's9', caption: 'Desktop dialog — centered, 520 px wide', html: c1Suggestion({ wide: true, form: form() }), notes: ['Same fields as the sheet. Drawn in a 600 px window at 0.65 of the phone zoom so it fits the same column; the dialog is 520 px at real size.'] },
    {
      id: 's10',
      caption: 'MacBook went offline while open — Host says so, Start agent disabled',
      html: c1Suggestion({ form: form({ host: { value: 'MacBook', lead: 'dot-off', state: 'error', hint: 'MacBook is offline', tone: 'error' } }), act: actions({ disabled: true }) }),
    },
    { id: 's11', caption: 'Context over 20,000 characters — count turns red, Start agent disabled', html: c1Fork({ form: form({ ...FORK_FORM, ctx: { ...FORK_CTX, count: '21,350', tone: 'over' } }), act: actions({ disabled: true }) }) },
    { id: 's12', caption: 'Host too old — listed with Update this host, not selectable', html: c1Suggestion({ form: form({ popover: { field: 'host', options: [{ label: 'MacBook', dot: 'on', selected: true }, { label: 'studio-pc', hint: 'Update this host', dot: 'on', disabled: true }] } }) }) },
  ]

  // ── C2: the card in the chat ────────────────────────────────────────
  const card = (o) => suggestionChat(suggestionCard(o))
  const C2 = [
    { id: 's1', caption: 'Waiting on you — suggested host, three lines of the briefing', html: card({ state: 'open', briefing: BRIEFING }), notes: ['While open, the workspace shows Needs you in the sidebar.'] },
    { id: 's2', caption: 'Briefing expanded', html: card({ state: 'open', briefing: [...BRIEFING, 'Compare their returns flow with ours, step by step.', 'Ask me before spending anything.'], expanded: true }) },
    { id: 's3', caption: 'Started — the card reads Started on MacBook with Open', html: card({ state: 'started' }), notes: ['The agent gets a message saying it started. If the app can’t reach work-box to report it, the card keeps “Started on MacBook” and retries telling the agent when the host is back.'] },
    { id: 's4', caption: 'Not moved — Not now was pressed', html: card({ state: 'declined' }), notes: ['The agent gets a message saying it was not moved.'] },
    { id: 's5', caption: 'App too old to start — the button is off', html: card({ state: 'oldApp', briefing: BRIEFING }) },
    { id: 's6', caption: 'No other host in the app — only Not now', html: card({ state: 'noHost', briefing: BRIEFING }) },
  ]

  // ── E1: the Fork menu ───────────────────────────────────────────────
  const ITEMS = [{ label: 'Fork in a new tab' }, { label: 'Fork in a new workspace' }]
  const menuWith = forkMenu([...ITEMS, { label: 'Fork on another host…', isNew: true }])
  const menuWithout = forkMenu(ITEMS)
  const forkScreen = (menu, extra = {}) => chatScreen({ title: 'Nightly sync', host: 'MacBook', body: forkTurn(menu), ...extra })
  const E1 = [
    { id: 's1', caption: 'Two or more hosts — a third item after Fork in a new workspace', html: forkScreen(menuWith), notes: ['Fork on another host… forks the chat up to this turn, then opens the sheet with the history as context.'] },
    { id: 's2', caption: 'One host — the item is hidden, the menu is unchanged', html: forkScreen(menuWithout) },
    { id: 's3', caption: 'Building the fork context failed — the sheet does not open', html: forkScreen('', { overlay: toast('Failed to fork chat') }) },
    { id: 's4', caption: 'Source host without fork context — the existing toast', html: forkScreen('', { overlay: toast('Update the host to use this.') }), notes: ['A source host without agentForkContext shows Fork’s existing toast for every Fork item.'] },
  ]

  // ── comparison cells ────────────────────────────────────────────────
  const sheetOf = (o) => c1Suggestion(o)
  const startingForm = { form: form({ locked: true }), act: actions({ loading: true }) }
  const newAgentChat = chatScreen({ title: 'Shelfwise teardown', host: 'MacBook', body: `${user('Shelfwise competitor teardown.')}${assistant('Starting on the MacBook. Before I sign up for the trial: which email should I use?')}` })
  const staysChat = suggestionChat(suggestionCard({ state: 'started' }), { overlay: toast('Started on MacBook', { icon: 'check-circle', action: 'Open' }) })
  const proj = (selected) => ({ field: 'project', options: [{ label: 'shop-api', selected: selected === 'shop-api' }, { label: 'docs-site', selected: selected === 'docs-site' }] })
  const noMatch = { value: BAD_PROJECT.value, lead: 'folder', state: 'placeholder' }
  const comparisons = {
    Q1: [
      { id: 's1', cells: { a: sheetOf(startingForm), b: sheetOf(startingForm) } },
      { id: 's2', cells: { a: newAgentChat, b: staysChat } },
    ],
    Q2: [
      { id: 's1', cells: { a: sheetOf({ form: form({ project: noMatch }), act: actions({ disabled: true }) }), b: sheetOf({ form: form({ project: { value: 'docs-site', lead: 'folder' } }) }) } },
      { id: 's2', cells: { a: sheetOf({ form: form({ project: { ...noMatch, state: 'placeholder open' }, popover: proj() }), act: actions({ disabled: true }) }), b: sheetOf({ form: form({ project: { value: 'docs-site', lead: 'folder', state: 'open' }, popover: proj('docs-site') }) }) } },
    ],
  }
  return { states: { C1, C2, E1 }, comparisons }
}

export function continueStates(kit) {
  const { states } = renderers(kit)
  const { comparisons } = renderers(kit.unmarked)
  return { ...states, ...comparisons }
}
