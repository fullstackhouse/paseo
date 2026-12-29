// Fictional data for the atlas.
// goal: what the work is for. d: the last finished milestones, now: the current one, l: the next ones.
// act: what the current one waits on. group: needs | moving | waiting | done (deriveWorkspaceAttention's verdict).
const ws = (name, project, host, group, done, total, last, goal, d, now, act, l, extra = {}) => ({ name, project, host, group, done, total, last, goal, d, now, act, l, ...extra })

export const WORKSPACES = [
  ws('Leaking roof claim', 'home', 'studio-mac', 'needs', 4, 7, '9h ago', 'Find out why the attic is damp and get the repair paid by whoever is responsible', ['Cause agreed with the inspector', 'Claim sent to the insurer'], 'Roofer confirms a visit', 'Send the email to the roofer', ['Insurer decides', 'Repair is done'], { more: 2, due: '29 Dec' }),
  ws('Marketplace teardowns', 'atlas-research', 'studio-mac', 'needs', 6, 7, '1d ago', 'Learn how 7 marketplaces handle orders, from real trial accounts', ['Vendora', 'Kioskly'], 'Tradely, the last one', 'Log in to the Tradely trial', []),
  ws('New hire: Ola Lis', 'office', 'laptop', 'needs', 2, 5, '5h ago', 'Ola can start work on 2 January', ['Contract drafted', 'Welcome mail sent'], 'Accounts for mail and chat', 'Create her mail account', ['Contract signed', 'First-day plan agreed'], { due: '2 Jan' }),
  ws('Flights to Lisbon', 'home', 'studio-mac', 'needs', 2, 4, '9d ago', 'A cheap week in Lisbon in February', ['Prices compared for 4 weeks', 'Three flights shortlisted'], 'Choosing the dates', 'Pick the dates and the flight', ['Tickets bought'], { due: '22 Dec', overdue: true, stale: true }),
  ws('Edits no longer clash', 'orbit', 'build-box', 'moving', 5, 8, '4m ago', 'Two people can edit the same record and both changes stay', ['Shipments', 'Addresses'], 'Products and their prices', 'Last checks are running', ['Order lines', 'Undo'], { was: 7 }),
  ws('Lists on shared code', 'orbit', 'build-box', 'moving', 35, 0, '20m ago', 'Replace each module’s own list code with the shared one', ['Option templates', 'Tax classes'], 'Work orders', 'Fixing a conflict with another change', [], { openEnded: true, start: { k: 'start', d: '24 Dec', label: 'Started as', t: 'Replace each module’s own list code with the shared one' }, recent: [
    { k: 'done', d: '27 Dec', t: 'Work centers' }, { k: 'done', d: '28 Dec', t: 'Option templates' }, { k: 'done', d: '28 Dec', t: 'Tax classes' }, { k: 'current', d: 'now', t: 'Work orders' }] }),
  ws('Record history labels', 'orbit', 'build-box', 'moving', 0, 0, '1h ago', 'Name every change in a record’s history in plain words', ['Unknown names show as stored'], 'Built, not pushed; browser tests are running', '', ['Push it and check it in the browser'], { summary: 'Names without a label now show as stored, so the change got much smaller.', steps: [
    { k: 'start', d: '26 Dec', label: 'Started as', t: 'Explain how records are declared today' },
    { k: 'goal', d: '28 Dec', label: 'Goal changed', t: 'Name every change in a record’s history' }] }),
  ws('CI bill under $3k', 'orbit', 'studio-mac', 'moving', 4, 6, '1h ago', 'Bring the monthly CI bill from $4.9k to under $3k', ['Fewer test machines per change', 'Two batches tested at once'], 'Two days of merge times measured', '', ['The rest of the savings found'], { due: '2 Jan' }),
  ws('Keep main green', 'orbit', 'build-box', 'moving', 0, 0, '', '', [], '', '', [], { noCard: true }),
  ws('Pantry moved to one cluster', 'pantry', 'studio-mac', 'waiting', 5, 6, '13h ago', 'Run Pantry on the shared cluster and drop the old one', ['Old cluster deleted', 'Stuck imports fixed'], 'First night without a stuck import', 'Tonight’s run', [], { due: '29 Dec' }),
  ws('Weekly meal picker', 'home', 'laptop', 'waiting', 2, 3, '1d ago', 'Meals pick themselves every Saturday', ['Failing login fixed', 'Run by hand once, worked'], 'First automatic run', 'Saturday, 08:00', [], { due: '2 Jan' }),
  ws('Ledger security sweep', 'ledger', 'studio-mac', 'waiting', 4, 5, '13h ago', 'No serious security alert left open in Ledger', ['Every alert fixed or closed', 'Automatic fixes turned on'], 'Safe updates merge themselves', 'Sam’s review', []),
  ws('Wall switches replaced', 'home', 'laptop', 'done', 3, 3, '2mo ago', 'Replace the three failing wall switches', ['All three switches work', 'Old ones removed'], '', '', []),
]

export const DETAIL = {
  summary: 'Six of seven are merged. Tradely’s login form is filled in; it needs you to press Log in.',
  buttons: ['Open the login page', 'Skip Tradely'],
  prs: [['212', 'Teardown: Kioskly', 'merged'], ['209', 'Teardown: Vendora', 'merged']],
  talk: ['Take Tradely next, then we are done.', 'Kioskly is merged. Tradely asks for a login, so I filled in the form and need you to press Log in.'],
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
