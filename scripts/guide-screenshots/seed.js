/**
 * Resets or seeds the guide demo account. Runs under mongosh:
 *
 *   mongosh "$GUIDE_MONGO_URI" --eval 'GUIDE_EMAIL="alex@example.com"; ACTION="reset"' seed.js
 *
 * ACTION:
 *   reset                   delete the account and everything it owns, so sign-up can run again
 *   seed                    add the demo conversations shown in the interface tour
 *   slack-origin            add one generic conversation started from a Slack channel (#general)
 *   mark-context-reloaded   set promptCacheReset metadata on the newest assistant reply
 *   clear-context-reloaded  clear promptCacheReset metadata on the newest assistant reply
 *
 * Optional with seed:
 *   ROLE="USER"      set the account's role (the first account on a server is ADMIN)
 *   EXTRAS="1"       also add saved memories and two archived chats, and let
 *                    regular users create Agent API keys
 *
 * Assistant replies are written directly, so no model is called.
 */

/* global db, GUIDE_EMAIL, ACTION, ROLE, EXTRAS, print, quit */

const SEED_TAG = 'docs-guide-seed'

if (typeof GUIDE_EMAIL === 'undefined' || !GUIDE_EMAIL) {
  print('ERROR: pass GUIDE_EMAIL')
  quit(1)
}

const user = db.users.findOne({ email: GUIDE_EMAIL })

if (ACTION === 'reset') {
  if (!user) {
    print('nothing to reset')
    quit(0)
  }
  const id = user._id
  const userId = String(id)
  for (const name of ['conversations', 'messages', 'presets', 'files', 'sharedlinks']) {
    db.getCollection(name).deleteMany({ user: userId })
  }
  for (const name of [
    'sessions',
    'tokens',
    'balances',
    'keys',
    'pluginauths',
    'memoryentries',
    'passkeys',
    'agentapikeys',
  ]) {
    db.getCollection(name).deleteMany({
      $or: [{ user: id }, { userId: id }, { email: GUIDE_EMAIL }],
    })
  }
  const agentIds = db.agents
    .find({ author: id }, { _id: 1 })
    .toArray()
    .map((agent) => agent._id)
  const promptGroupIds = db.promptgroups
    .find({ author: id }, { _id: 1 })
    .toArray()
    .map((group) => group._id)
  db.aclentries.deleteMany({
    $or: [{ principalId: id }, { resourceId: { $in: [...agentIds, ...promptGroupIds] } }],
  })
  db.prompts.deleteMany({ $or: [{ author: id }, { groupId: { $in: promptGroupIds } }] })
  db.promptgroups.deleteMany({ author: id })
  db.agents.deleteMany({ author: id })
  db.actions.deleteMany({ user: id })
  db.users.deleteOne({ _id: id })
  print(`reset ${GUIDE_EMAIL}`)
  quit(0)
}

if (ACTION === 'slack-origin') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  const userId = String(user._id)
  const at = new Date()
  const conversationId = crypto.randomUUID()
  const userMessageId = crypto.randomUUID()
  db.conversations.insertOne({
    conversationId,
    title: 'Release checklist for Friday',
    user: userId,
    endpoint: 'openAI',
    model: 'gpt-4o',
    messages: [],
    tags: [SEED_TAG],
    isTemporary: false,
    isArchived: false,
    channel: {
      provider: 'slack',
      teamId: 'T0DEMO0001',
      channelId: 'C0DEMO0001',
      threadTs: '1700000000.000100',
      name: 'general',
      url: 'https://acme-demo.slack.com/archives/C0DEMO0001/p1700000000000100',
    },
    createdAt: at,
    updatedAt: at,
  })
  db.messages.insertMany([
    {
      messageId: userMessageId,
      conversationId,
      user: userId,
      parentMessageId: '00000000-0000-0000-0000-000000000000',
      sender: 'User',
      text: "Summarize our release checklist for Friday's deploy.",
      isCreatedByUser: true,
      error: false,
      unfinished: false,
      createdAt: at,
      updatedAt: at,
    },
    {
      messageId: crypto.randomUUID(),
      conversationId,
      user: userId,
      parentMessageId: userMessageId,
      sender: 'GPT-4o',
      text: 'Here is the release checklist for Friday:\n\n1. **Freeze merges** by 14:00 UTC and verify CI is green.\n2. **Run staging smoke tests** after applying migrations.\n3. **Tag the release** and share the rollout link in `#general`.',
      isCreatedByUser: false,
      error: false,
      unfinished: false,
      endpoint: 'openAI',
      model: 'gpt-4o',
      createdAt: new Date(at.getTime() + 5000),
      updatedAt: new Date(at.getTime() + 5000),
    },
  ])
  print(`SLACK_CONVERSATION=${conversationId}`)
  quit(0)
}

if (ACTION === 'mark-context-reloaded' || ACTION === 'clear-context-reloaded') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  const latest = db.messages
    .find({ user: String(user._id), isCreatedByUser: false })
    .sort({ createdAt: -1 })
    .limit(1)
    .toArray()[0]
  if (!latest) {
    print('ERROR: no assistant message found')
    quit(1)
  }
  const update =
    ACTION === 'mark-context-reloaded'
      ? { $set: { 'metadata.promptCacheReset': ['mcp_hidden'] } }
      : { $unset: { 'metadata.promptCacheReset': '' } }
  db.messages.updateOne({ _id: latest._id }, update)
  print(`${ACTION} ${latest.messageId}`)
  quit(0)
}

if (ACTION !== 'seed') {
  print(
    'ERROR: ACTION must be "reset", "seed", "slack-origin", "mark-context-reloaded", or "clear-context-reloaded"',
  )
  quit(1)
}
if (!user) {
  print(`ERROR: no user ${GUIDE_EMAIL}`)
  quit(1)
}

const userId = String(user._id)
db.messages.deleteMany({
  user: userId,
  conversationId: {
    $in: db.conversations
      .find({ user: userId, tags: SEED_TAG }, { conversationId: 1 })
      .toArray()
      .map((c) => c.conversationId),
  },
})
db.conversations.deleteMany({ user: userId, tags: SEED_TAG })

if (typeof ROLE !== 'undefined' && ROLE) {
  db.users.updateOne({ _id: user._id }, { $set: { role: ROLE } })
}
const withExtras = typeof EXTRAS !== 'undefined' && EXTRAS === '1'

const CHATS = [
  {
    endpoint: 'openAI',
    model: 'gpt-4o',
    title: 'Plan a team offsite',
    user: 'Help me plan a one-day offsite for a team of eight.',
    assistant:
      'Here is a simple plan:\n\n1. **Morning:** a short kickoff and a review of the last quarter.\n2. **Midday:** lunch somewhere walkable, then a hands-on workshop.\n3. **Afternoon:** two breakout sessions on next quarter’s goals.\n4. **Wrap-up:** agree on three action items and owners.\n\nWant me to draft the invitation too?',
  },
  {
    endpoint: 'anthropic',
    model: 'claude-sonnet-4-5',
    title: 'Summarize meeting notes',
    user: 'Summarize these notes in three bullet points.',
    assistant: 'Sure. Paste the notes and I will keep it to three bullets.',
  },
  {
    endpoint: 'google',
    model: 'gemini-2.5-flash',
    title: 'Draft a welcome email',
    user: 'Draft a short welcome email for a new teammate.',
    assistant: 'Welcome aboard! We are glad you are here...',
  },
  {
    endpoint: 'openAI',
    model: 'gpt-4o',
    title: 'Explain SQL joins',
    user: 'Explain inner and left joins with an example.',
    assistant: 'An inner join keeps only matching rows...',
  },
  {
    endpoint: 'anthropic',
    model: 'claude-sonnet-4-5',
    title: 'Weekly meal plan',
    user: 'Suggest a simple vegetarian meal plan for the week.',
    assistant: 'Here is a balanced plan for seven days...',
  },
  {
    endpoint: 'google',
    model: 'gemini-2.5-flash',
    title: 'Ideas for a blog post',
    user: 'Give me five blog post ideas about remote work.',
    assistant: '1. Building rituals across time zones...',
  },
]

const ARCHIVED = [
  {
    endpoint: 'openAI',
    model: 'gpt-4o',
    title: 'Trip packing list',
    user: 'Make a packing list for a three-day hiking trip.',
    assistant: 'Here is a compact list, grouped by category...',
  },
  {
    endpoint: 'anthropic',
    model: 'claude-sonnet-4-5',
    title: 'Book club questions',
    user: 'Suggest five discussion questions for a book club.',
    assistant: '1. Which character changed the most, and why?...',
  },
]

const now = new Date()
const HOUR = 60 * 60 * 1000
const conversations = []
const messages = []

const all = withExtras
  ? [...CHATS, ...ARCHIVED.map((chat) => ({ ...chat, archived: true }))]
  : CHATS
for (const [index, chat] of all.entries()) {
  // The first chat is the most recent; the rest step back so the sidebar shows date groups.
  const at = new Date(now.getTime() - (index === 0 ? 0.1 : index * 20) * HOUR)
  const conversationId = crypto.randomUUID()
  const userMessageId = crypto.randomUUID()
  conversations.push({
    conversationId,
    title: chat.title,
    user: userId,
    endpoint: chat.endpoint,
    model: chat.model,
    messages: [],
    tags: [SEED_TAG],
    isTemporary: false,
    isArchived: chat.archived === true,
    createdAt: at,
    updatedAt: at,
  })
  messages.push(
    {
      messageId: userMessageId,
      conversationId,
      user: userId,
      parentMessageId: '00000000-0000-0000-0000-000000000000',
      sender: 'User',
      text: chat.user,
      isCreatedByUser: true,
      error: false,
      unfinished: false,
      createdAt: at,
      updatedAt: at,
    },
    {
      messageId: crypto.randomUUID(),
      conversationId,
      user: userId,
      parentMessageId: userMessageId,
      sender: chat.endpoint === 'openAI' ? 'GPT-4o' : 'Assistant',
      text: chat.assistant,
      isCreatedByUser: false,
      error: false,
      unfinished: false,
      endpoint: chat.endpoint,
      model: chat.model,
      createdAt: new Date(at.getTime() + 5000),
      updatedAt: new Date(at.getTime() + 5000),
    },
  )
}

db.conversations.insertMany(conversations)
db.messages.insertMany(messages)
if (withExtras) {
  db.roles.updateOne(
    { name: 'USER' },
    { $set: { 'permissions.REMOTE_AGENTS.USE': true, 'permissions.REMOTE_AGENTS.CREATE': true } },
  )
  db.memoryentries.deleteMany({ userId: user._id })
  const MEMORIES = [
    ['preferences', 'Prefers short answers with bullet points.'],
    ['work', 'Works as a product designer on a team of eight.'],
    ['personal', 'Is learning Spanish and practices on weekends.'],
  ]
  db.memoryentries.insertMany(
    MEMORIES.map(([key, value], index) => ({
      userId: user._id,
      key,
      value,
      tokenCount: 8 + index * 2,
      updated_at: new Date(now.getTime() - index * 26 * HOUR),
    })),
  )
}

print(`seeded ${conversations.length} conversations`)
print(`FIRST_CONVERSATION=${conversations[0].conversationId}`)
