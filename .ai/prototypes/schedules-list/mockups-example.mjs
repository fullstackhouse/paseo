// Example mockup module for area A: fixtures, the surface's renderers and the states of each
// view. Copy to mockups-<area>.mjs, import it in generate.mjs and list it in `states`.
//
// Contract: exampleStates(kit) returns { <viewId>: { name, states, unused? } } where
//   name    the view's name, equal to the spec's "### A1 <name>" heading;
//   states  [{ id: 's1', caption: 'One line: which state', html: '<div class="frame ka-frame">…</div>',
//             notes: ['Behaviour a frame cannot show (optional)'] }];
//   unused  retired state ids with why, never drawn again: 's3, s9–s11 (Q1 decided: (a))'.
// kit = { ic, esc, change, unmarked, marks }: ic(name) renders a sprite icon (BASE_ICONS + `icons`
// from the config), esc() escapes text, change('new'|'changed'|'removed') returns the attribute that
// marks an element against today's app (`<tr${change('new')}>`); only on views whose Change bullet
// says Changed. A removed element stays in the html; the atlas shows it only while Changes is on.
// kit.unmarked is the same kit with marks off and removed parts hidden (kit.unmarked.marks ===
// false): draw comparison cells with it.
//
// Views draw the proposal only: decided answers plus each open question's recommended option, no
// option banners. The other options go on the question's comparison page: key the question id
// (Q1) with one row per story step, `{ id: 's1', step: 'Marta starts the order.', cells }`, one
// cell per option — see exampleComparisons.
// Fixtures are fictional. Draw the app's real anatomy: here the Open Mercato backend shell from the
// engine (screens.css: .app, .sidebar, .topbar, .page, .dt, .empty); app-specific styles go in a
// prefixed block at the end of screens.css.

export const EXAMPLE_ICONS = {
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
}

export function exampleStates({ ic, esc }) {
  return exampleRenderers({ ic, esc }).views
}

function exampleRenderers({ ic, esc }) {
  // ── fixtures (fictional) ───────────────────────────────────────────────
  const PEOPLE = [
    { name: 'Marta Lis', team: 'Hall B', status: ['Active', 'success'] },
    { name: 'Tomasz Wrona', team: 'Hall A', status: ['Active', 'success'] },
    { name: 'Ola Mazur', team: 'Hall B', status: ['Invited', 'neutral'] },
  ]

  // ── shell: one backend page at 1440 ───────────────────────────────────
  function page({ crumbs, body, overlay = '' }) {
    return `<div class="frame ka-frame"><div class="ka-screen app">
      <aside class="sidebar"><div class="sidebar-brand"><span class="brand-mark">A</span>Acme</div>
        <div class="sidebar-search">${ic('search')}Search…</div>
        <nav class="sidebar-nav"><div><div class="nav-group">Team${ic('chevron-down')}</div><div class="nav-items"><a class="nav-item active">${ic('users')}People</a></div></div></nav></aside>
      <div class="main"><header class="topbar"><div class="topbar-left"><nav class="crumbs">${ic('home')}${crumbs.map((c) => `${ic('chevron-right')}<span>${esc(c)}</span>`).join('')}</nav></div></header>
        <main class="page">${body}</main></div>
      ${overlay}
    </div></div>`
  }
  const head = (title, actions = '') => `<div class="page-head"><div><h1 class="t-page-title">${esc(title)}</h1></div><div class="page-actions">${actions}</div></div>`
  const table = (rows) => `<div class="dt"><table class="table"><thead><tr><th>Name</th><th>Team</th><th>Status</th></tr></thead><tbody>${rows
    .map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.team)}</td><td><span class="badge badge-${p.status[1]}">${esc(p.status[0])}</span></td></tr>`)
    .join('')}</tbody></table></div>`
  const add = `<button type="button" class="btn btn-primary btn-sm">${ic('plus')}Add person</button>`

  // ── views: name, then one entry per state; ids sN are review anchors ─────
  const views = {
    A1: { name: 'People', states: [
      { id: 's1', caption: 'Normal — three people', html: page({ crumbs: ['Team', 'People'], body: `${head('People', add)}${table(PEOPLE)}` }) },
      {
        id: 's2',
        caption: 'Empty — nobody added yet',
        html: page({ crumbs: ['Team', 'People'], body: `${head('People', add)}<div class="empty"><div class="empty-icon">${ic('users')}</div><b>No people yet</b><span class="muted">Add the first person to start.</span></div>` }),
        notes: ['Add person opens A2.'],
      },
    ] },
    A2: { name: 'Add person', states: [
      { id: 's1', caption: 'Blank form', html: page({ crumbs: ['Team', 'People', 'New'], body: `${head('Add person')}<div class="card" style="padding:1rem;max-width:32rem"><div class="field"><label>Name</label><span class="input"></span></div></div>` }) },
    ] },
  }
  return { views }
}

// One comparison page per open question: `Q1` from the spec's "## Open questions", one row per
// story step (ids s1…sN, in order), each with its `step` caption and one cell per option letter.
// Same renderers as the views, through kit.unmarked. The question, option names, summaries and
// trade-offs are read from the spec.
export function exampleComparisons(kit) {
  const { views } = exampleRenderers(kit.unmarked)
  return {
    Q1: [
      { id: 's1', step: 'Marta adds Ola to the team.', cells: { a: views.A1.states[0].html, b: views.A2.states[0].html } },
    ],
  }
}
