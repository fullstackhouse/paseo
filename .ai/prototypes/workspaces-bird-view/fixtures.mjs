// Fictional data for the atlas. group: needs | moving | waiting | done (deriveWorkspaceAttention's verdict).
const ws = (name, project, host, group, done, total, act, last, extra = {}) => ({ name, project, host, group, done, total, act, last, ...extra })

export const WORKSPACES = [
  ws('Leaking roof claim', 'home', 'studio-mac', 'needs', 4, 7, 'Send the email to the roofer', '9h ago', { more: 2, due: '29 Dec', steps: [
    { k: 'start', d: '3 Dec', label: 'Started as', t: 'Find out where the damp in the attic comes from' },
    { k: 'goal', d: '11 Dec', label: 'Goal changed', t: 'Get the repair paid by whoever is responsible' },
    { k: 'done', d: '5 Dec', t: 'Plumbing ruled out' },
    { k: 'done', d: '11 Dec', t: 'Cause agreed with the inspector' },
    { k: 'current', d: 'now', t: 'Roofer confirms a visit' },
    { k: 'left', t: 'Insurer decides' }] }),
  ws('Marketplace teardowns', 'atlas-research', 'studio-mac', 'needs', 6, 7, 'Log in to the Tradely trial', '1d ago'),
  ws('New hire: Ola Lis', 'office', 'laptop', 'needs', 2, 5, 'Create her mail account', '5h ago', { due: '2 Jan' }),
  ws('Flights to Lisbon', 'home', 'studio-mac', 'needs', 2, 4, 'Pick the dates and the flight', '9d ago', { due: '22 Dec', overdue: true, stale: true }),
  ws('Edits no longer clash', 'orbit', 'build-box', 'moving', 5, 8, 'Product form is in checks', '4m ago', { was: 7 }),
  ws('Lists on shared code', 'orbit', 'build-box', 'moving', 35, 0, 'Moving work orders', '20m ago', { openEnded: true, start: { k: 'start', d: '24 Dec', label: 'Started as', t: 'Replace each module’s own list code with the shared one' }, recent: [
    { k: 'done', d: '27 Dec', t: 'Work centers' }, { k: 'done', d: '28 Dec', t: 'Option templates' }, { k: 'done', d: '28 Dec', t: 'Tax classes' }, { k: 'current', d: 'now', t: 'Work orders' }] }),
  ws('Record history labels', 'orbit', 'build-box', 'moving', 0, 0, 'Browser tests are running', '1h ago', { steps: [
    { k: 'start', d: '26 Dec', label: 'Started as', t: 'Explain how records are declared today' },
    { k: 'goal', d: '28 Dec', label: 'Goal changed', t: 'Name every change in a record’s history' }] }),
  ws('CI bill under $3k', 'orbit', 'studio-mac', 'moving', 4, 6, 'Measuring for two days', '1h ago', { due: '2 Jan' }),
  ws('Keep main green', 'orbit', 'build-box', 'moving', 0, 0, 'Fixing a flaky order test', '', { noCard: true }),
  ws('Pantry moved to one cluster', 'pantry', 'studio-mac', 'waiting', 5, 6, 'Nightly check', '13h ago', { due: '29 Dec' }),
  ws('Weekly meal picker', 'home', 'laptop', 'waiting', 2, 3, 'Saturday’s run', '1d ago', { due: '2 Jan' }),
  ws('Ledger security sweep', 'ledger', 'studio-mac', 'waiting', 4, 5, 'Sam reviews the auto-merge fix', '13h ago'),
  ws('Wall switches replaced', 'home', 'laptop', 'done', 3, 3, 'Everything is finished', '2mo ago'),
]

export const DETAIL = {
  w: WORKSPACES[1], updates: 40,
  asks: ['Log in to the Tradely trial'],
  steps: [
    { k: 'start', d: '20 Dec', label: 'Started as', t: 'Tear down 7 marketplaces one at a time, then update the index' },
    { k: 'done', d: '20 Dec', t: 'Shoply' },
    { k: 'done', d: '20 Dec', t: 'Cartwell' },
    { k: 'done', d: '20 Dec', t: 'Bazario' },
    { k: 'done', d: '20 Dec', t: 'Stallbase' },
    { k: 'done', d: '27 Dec', t: 'Vendora' },
    { k: 'done', d: '27 Dec', t: 'Kioskly' },
    { k: 'current', d: 'now', t: 'Tradely, waiting for your login' },
  ],
}

export const GROWN = {
  w: WORKSPACES.find((w) => w.was), updates: 58,
  steps: [
    { k: 'start', d: '27 Dec', label: 'Started as', t: 'Two people can edit one record without refusals' },
    { k: 'done', d: '27 Dec', t: 'Customers' },
    { k: 'done', d: '27 Dec', t: 'Suppliers' },
    { k: 'added', d: '28 Dec', t: '2 milestones added' },
    { k: 'dropped', d: '28 Dec', t: 'Lists saved whole' },
    { k: 'done', d: '28 Dec', t: 'Payments' },
    { k: 'done', d: '28 Dec', t: 'Shipments' },
    { k: 'done', d: '28 Dec', t: 'Addresses' },
    { k: 'current', d: 'now', t: 'Products' },
    { k: 'left', t: 'Order lines' },
    { k: 'left', t: 'Undo' },
  ],
}

export const LOG = [
  { d: '27 Dec 20:24', s: 'waiting on you', t: 'Kioskly is closed out. Tradely’s login form is filled in; it needs you to press Log in.' },
  { d: '27 Dec 18:14', s: 'working', t: 'Kioskly is merged. Starting Tradely, the last one.' },
  { d: '27 Dec 17:02', s: 'waiting on you', t: 'Kioskly’s teardown is ready to merge.' },
  { d: '20 Dec 23:16', s: 'working', t: 'Vendora’s trial is open; taking screenshots of its order pages.' },
  { d: '20 Dec 21:40', s: 'working', t: 'Four of seven are merged. Vendora is next.' },
  { d: '20 Dec 13:23', s: 'working', t: 'Shoply and Cartwell are merged.' },
  { d: '20 Dec 13:19', s: 'working', t: 'Took over the teardowns. Starting with Shoply.' },
]
