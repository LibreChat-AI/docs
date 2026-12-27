/**
 * Resets or seeds the guide demo account. Runs under mongosh:
 *
 *   mongosh "$GUIDE_MONGO_URI" --eval 'GUIDE_EMAIL="alex@example.com"; ACTION="reset"' seed.js
 *
 * ACTION:
 *   reset                   delete the account and everything it owns, so sign-up can run again
 *   seed                    add the demo conversations shown in the interface tour
 *   slack-origin            add one generic conversation started from a Slack channel (#general)
 *   compacted-chat          add one conversation whose context was compacted, with a stored summary
 *   mark-context-reloaded   set promptCacheReset metadata on the newest assistant reply
 *   clear-context-reloaded  clear promptCacheReset metadata on the newest assistant reply
 *   schedules-due           make the account's active schedules due now, so the next pass runs them
 *   schedule-overdue        make the schedule named SCHEDULE_NAME 70 minutes overdue, so the
 *                           next pass records that run as missed
 *   event-grant-expired     move the account's event subscription tool access end into the past
 *   set-role                set only the account's role (pass ROLE), without seeding chats
 *   share-skill             hand the account's skill named SKILL_NAME to the demo teammate and
 *                           leave the account as its Viewer, to show a skill shared with someone
 *   artifact-chat           add a conversation referencing an Artifact Library artifact
 *                           (pass ARTIFACT_ID, ARTIFACT_TITLE, optional ARTIFACT_KIND)
 *   tool-rating-doubt       add an agent conversation whose activity group has a doubtful tool
 *                           call rating (1 to look at)
 *   insights-demo           seed multi-day demo conversations, messages, transactions and
 *                           teammates for the Admin Insights dashboard
 *
 * Optional with seed:
 *   ROLE="USER"       set the account's role (the first account on a server is ADMIN)
 *   EXTRAS="1"        also add saved memories and two archived chats, and let
 *                     regular users create Agent API keys
 *   SHARE_PERMS="1"   grant the USER role people-picker, project-sharing, skill-sharing, and
 *                     shared-link permissions, and seed the demo "Design Team" group
 *   SHARE_CHATS="0"   when combined with SHARE_PERMS="1" (or ACTION="set-share-perms"),
 *                     disable PROJECTS.SHARE_CHATS so the dialog opens as "Share link to chat"
 *
 * Assistant replies are written directly, so no model is called.
 */

/* global db, GUIDE_EMAIL, ACTION, ROLE, EXTRAS, SHARE_PERMS, SHARE_CHATS, SKILL_NAME, SCHEDULE_NAME, ARTIFACT_ID, ARTIFACT_TITLE, ARTIFACT_KIND, AGENT_ID, AGENT_NAME, BANNER_MESSAGE, print, quit */

const SEED_TAG = 'docs-guide-seed'
const DEMO_TEAMMATE_EMAIL = 'sam@example.com'
const DEMO_GROUP_NAME = 'Design Team'

if (typeof GUIDE_EMAIL === 'undefined' || !GUIDE_EMAIL) {
  print('ERROR: pass GUIDE_EMAIL')
  quit(1)
}

const user = db.users.findOne({ email: GUIDE_EMAIL })

function deleteUserData(target) {
  if (!target) {
    return
  }
  const id = target._id
  const userId = String(id)
  for (const name of [
    'conversations',
    'messages',
    'presets',
    'files',
    'sharedlinks',
    'conversationtags',
  ]) {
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
      $or: [{ user: id }, { userId: id }, { email: target.email }],
    })
  }
  const projectIds = db.chatprojects
    .find({ user: userId }, { _id: 1 })
    .toArray()
    .map((project) => project._id)
  const agentIds = db.agents
    .find({ author: id }, { _id: 1 })
    .toArray()
    .map((agent) => agent._id)
  const promptGroupIds = db.promptgroups
    .find({ author: id }, { _id: 1 })
    .toArray()
    .map((group) => group._id)
  const skillIds = db.skills
    .find({ author: id }, { _id: 1 })
    .toArray()
    .map((skill) => skill._id)
  const artifactIds = db.artifacts.find({ author: id }, { _id: 1, artifactId: 1 }).toArray()
  const artifactObjectIds = artifactIds.map((artifact) => artifact._id)
  const artifactStringIds = artifactIds.map((artifact) => artifact.artifactId)
  db.aclentries.deleteMany({
    $or: [
      { principalId: id },
      {
        resourceId: {
          $in: [...agentIds, ...promptGroupIds, ...projectIds, ...skillIds, ...artifactObjectIds],
        },
      },
    ],
  })
  if (artifactStringIds.length > 0) {
    for (const name of [
      'artifactversions',
      'artifactnotes',
      'artifactmarkups',
      'artifactreports',
      'artifactlinks',
      'artifactconsents',
    ]) {
      db.getCollection(name).deleteMany({ artifactId: { $in: artifactStringIds } })
    }
    db.artifacts.deleteMany({ author: id })
  }
  db.artifactnotes.deleteMany({ author: id })
  db.artifactmarkups.deleteMany({ author: id })
  db.transactions.deleteMany({ user: id })
  db.skillrevisions.deleteMany({
    $or: [{ skillId: { $in: skillIds } }, { author: id }, { userId: id }],
  })
  db.skillfiles.deleteMany({ skillId: { $in: skillIds } })
  db.skills.deleteMany({ author: id })
  if (projectIds.length > 0) {
    db.projectchats.deleteMany({
      $or: [{ projectId: { $in: projectIds } }, { user: userId }],
    })
  } else {
    db.projectchats.deleteMany({ user: userId })
  }
  db.chatprojects.deleteMany({ user: userId })
  // Marketplace data: the account's listings with their versions, reports and installs.
  const listingIds = db.listings
    .find({ ownerId: id }, { _id: 1 })
    .toArray()
    .map((listing) => listing._id)
  for (const name of ['listingversions', 'listingreports', 'listingjobs', 'installs']) {
    db.getCollection(name).deleteMany({ listingId: { $in: listingIds } })
  }
  db.installs.deleteMany({ userId: id })
  db.listings.deleteMany({ ownerId: id })
  db.aclentries.deleteMany({ resourceId: { $in: listingIds } })
  db.prompts.deleteMany({ $or: [{ author: id }, { groupId: { $in: promptGroupIds } }] })
  db.promptgroups.deleteMany({ author: id })
  db.agents.deleteMany({ author: id })
  db.actions.deleteMany({ user: id })
  db.schedules.deleteMany({ user: id })
  db.scheduleruns.deleteMany({ user: id })
  db.mcpservers.deleteMany({ author: id })
  db.users.deleteOne({ _id: id })
}

if (ACTION === 'reset') {
  const teammate = db.users.findOne({ email: DEMO_TEAMMATE_EMAIL })
  const secondTeammate = db.users.findOne({ email: 'jordan@example.com' })
  const demoGroup = db.groups.findOne({ name: DEMO_GROUP_NAME, source: 'local' })
  if (demoGroup) {
    db.aclentries.deleteMany({ principalId: demoGroup._id })
    db.groups.deleteOne({ _id: demoGroup._id })
  }
  deleteUserData(teammate)
  deleteUserData(secondTeammate)
  if (!user) {
    print('nothing to reset')
    quit(0)
  }
  deleteUserData(user)
  print(`reset ${GUIDE_EMAIL}`)
  quit(0)
}

if (ACTION === 'artifact-chat') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  if (typeof ARTIFACT_ID === 'undefined' || !ARTIFACT_ID) {
    print('ERROR: pass ARTIFACT_ID')
    quit(1)
  }
  const title =
    typeof ARTIFACT_TITLE !== 'undefined' && ARTIFACT_TITLE ? ARTIFACT_TITLE : 'Pricing Page'
  const kind = typeof ARTIFACT_KIND !== 'undefined' && ARTIFACT_KIND ? ARTIFACT_KIND : 'html'
  const agentId = typeof AGENT_ID !== 'undefined' && AGENT_ID ? AGENT_ID : undefined
  const sender = typeof AGENT_NAME !== 'undefined' && AGENT_NAME ? AGENT_NAME : 'GPT-4o'
  const userId = String(user._id)
  const at = new Date()
  const conversationId = crypto.randomUUID()
  const userMessageId = crypto.randomUUID()
  const assistantMessageId = crypto.randomUUID()
  db.conversations.insertOne({
    conversationId,
    title: 'Pricing page layout',
    user: userId,
    endpoint: agentId ? 'agents' : 'openAI',
    ...(agentId ? { agent_id: agentId } : { model: 'gpt-4o' }),
    messages: [],
    tags: [SEED_TAG],
    isTemporary: false,
    isArchived: false,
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
      text: 'Build a simple pricing page with Starter, Pro, and Team plans.',
      isCreatedByUser: true,
      error: false,
      unfinished: false,
      createdAt: at,
      updatedAt: at,
    },
    {
      messageId: assistantMessageId,
      conversationId,
      user: userId,
      parentMessageId: userMessageId,
      sender,
      text: '',
      content: [
        {
          type: 'tool_call',
          tool_call: {
            type: 'tool_call',
            id: `call_artifact_${Date.now()}`,
            stepId: `step_artifact_${Date.now()}`,
            name: 'create_artifact',
            args: JSON.stringify({ title, kind }),
            output: JSON.stringify({
              artifact_id: ARTIFACT_ID,
              version: 1,
              kind,
              title,
            }),
            progress: 1,
            runStepStatus: 'completed',
          },
        },
        {
          type: 'text',
          text: `I created **${title}** with three plans side by side. Open it to review the layout or mark any section you want me to change.`,
        },
      ],
      isCreatedByUser: false,
      error: false,
      unfinished: false,
      endpoint: agentId ? 'agents' : 'openAI',
      ...(agentId ? { model: agentId } : { model: 'gpt-4o' }),
      createdAt: new Date(at.getTime() + 4000),
      updatedAt: new Date(at.getTime() + 4000),
    },
  ])
  print(`ARTIFACT_CONVERSATION=${conversationId}`)
  quit(0)
}

if (ACTION === 'tool-rating-doubt') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  const agentId = typeof AGENT_ID !== 'undefined' && AGENT_ID ? AGENT_ID : undefined
  const sender = typeof AGENT_NAME !== 'undefined' && AGENT_NAME ? AGENT_NAME : 'Build Helper'
  const userId = String(user._id)
  const at = new Date()
  const conversationId = crypto.randomUUID()
  const userMessageId = crypto.randomUUID()
  const assistantMessageId = crypto.randomUUID()
  db.conversations.insertOne({
    conversationId,
    title: 'Check failed build log',
    user: userId,
    endpoint: agentId ? 'agents' : 'openAI',
    ...(agentId ? { agent_id: agentId } : { model: 'gpt-4o' }),
    messages: [],
    tags: [SEED_TAG],
    isTemporary: false,
    isArchived: false,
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
      text: 'Find the last failed build and tell me which test broke.',
      isCreatedByUser: true,
      error: false,
      unfinished: false,
      createdAt: at,
      updatedAt: at,
    },
    {
      messageId: assistantMessageId,
      conversationId,
      user: userId,
      parentMessageId: userMessageId,
      sender,
      text: '',
      content: [
        {
          type: 'tool_call',
          tool_call: {
            type: 'tool_call',
            id: 'call_rating_0',
            stepId: 'step_rating_0',
            name: 'list_builds',
            args: JSON.stringify({
              intent: 'Find the last failed build',
              branch: 'main',
              status: 'failed',
            }),
            output: 'Build #482 (main) failed at 14:18 UTC during the test step.',
            progress: 1,
            runStepStatus: 'completed',
            rating: { verdict: 'yes', probability: 0.97 },
          },
        },
        {
          type: 'tool_call',
          tool_call: {
            type: 'tool_call',
            id: 'call_rating_1',
            stepId: 'step_rating_1',
            name: 'read_build_log',
            args: JSON.stringify({
              intent: 'Read the log around the error',
              buildId: 482,
              lines: 40,
            }),
            output:
              '[14:16:02] Installing dependencies...\n[14:17:10] Running 142 tests...\n[truncated after 40 lines]',
            progress: 1,
            runStepStatus: 'completed',
            rating: { verdict: 'no', probability: 0.1, reason: 'cut_off' },
          },
        },
        {
          type: 'text',
          text: 'Build **#482** on `main` failed during the test step. The log snippet ended before the failing test line appeared.',
        },
      ],
      isCreatedByUser: false,
      error: false,
      unfinished: false,
      endpoint: agentId ? 'agents' : 'openAI',
      ...(agentId ? { model: agentId } : { model: 'gpt-4o' }),
      createdAt: new Date(at.getTime() + 4000),
      updatedAt: new Date(at.getTime() + 4000),
    },
  ])
  print(`RATED_CONVERSATION=${conversationId}`)
  quit(0)
}

if (ACTION === 'insights-demo') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  const now = new Date()
  const HOUR = 60 * 60 * 1000
  const DAY = 24 * HOUR
  const ensureUser = (email, name, username) => {
    let found = db.users.findOne({ email })
    if (!found) {
      const res = db.users.insertOne({
        name,
        username,
        email,
        emailVerified: true,
        provider: 'local',
        role: 'USER',
        nameTokens: name.toLowerCase().split(/\s+/),
        emailTokens: [email, ...email.split(/[@.]/)],
        usernameTokens: [username],
        createdAt: new Date(now.getTime() - 3 * DAY),
        updatedAt: now,
      })
      found = db.users.findOne({ _id: res.insertedId })
    }
    return found
  }
  const sam = ensureUser(DEMO_TEAMMATE_EMAIL, 'Sam Rivera', 'samrivera')
  const jordan = ensureUser('jordan@example.com', 'Jordan Lee', 'jordanlee')

  const accounts = [user, sam, jordan]
  const samples = [
    [
      0,
      0,
      'Q3 release notes draft',
      'gpt-4o',
      'openAI',
      'Draft concise release notes for v2.4.',
      1420,
      680,
      -3200,
    ],
    [
      1,
      0,
      'Customer onboarding FAQ',
      'claude-sonnet-4-5',
      'anthropic',
      'Summarize our top five onboarding questions.',
      1850,
      910,
      -4800,
    ],
    [
      2,
      1,
      'SQL cohort query',
      'gpt-4.1',
      'openAI',
      'Write a weekly retention query by signup cohort.',
      1100,
      540,
      -2900,
    ],
    [
      0,
      1,
      'Design review agenda',
      'gpt-4o-mini',
      'openAI',
      'Create a 30-minute design review agenda.',
      820,
      410,
      -900,
    ],
    [
      1,
      2,
      'API pagination review',
      'claude-sonnet-4-5',
      'anthropic',
      'Compare cursor and offset pagination for our feed.',
      2100,
      980,
      -5600,
    ],
    [
      2,
      3,
      'Weekly sprint summary',
      'gpt-4o',
      'openAI',
      'Turn these four bullet points into a status update.',
      960,
      490,
      -2400,
    ],
    [
      0,
      4,
      'Pricing page copy',
      'gpt-4.1',
      'openAI',
      'Tighten the Pro and Team tier descriptions.',
      1340,
      620,
      -3500,
    ],
    [
      1,
      5,
      'Support macro refresh',
      'gpt-4o-mini',
      'openAI',
      'Rewrite our refund policy reply in plain language.',
      740,
      380,
      -850,
    ],
  ]

  for (const [
    acctIdx,
    daysAgo,
    title,
    model,
    endpoint,
    promptText,
    promptTokens,
    compTokens,
    rawAmount,
  ] of samples) {
    const owner = accounts[acctIdx]
    const ownerId = String(owner._id)
    const at = new Date(now.getTime() - daysAgo * DAY - (acctIdx + 2) * HOUR)
    const conversationId = crypto.randomUUID()
    const userMsgId = crypto.randomUUID()
    const asstMsgId = crypto.randomUUID()
    db.conversations.insertOne({
      conversationId,
      title,
      user: ownerId,
      endpoint,
      model,
      messages: [],
      tags: [SEED_TAG],
      isTemporary: false,
      isArchived: false,
      createdAt: at,
      updatedAt: at,
    })
    db.messages.insertMany([
      {
        messageId: userMsgId,
        conversationId,
        user: ownerId,
        parentMessageId: '00000000-0000-0000-0000-000000000000',
        sender: 'User',
        text: promptText,
        isCreatedByUser: true,
        error: false,
        unfinished: false,
        tokenCount: promptTokens,
        createdAt: at,
        updatedAt: at,
      },
      {
        messageId: asstMsgId,
        conversationId,
        user: ownerId,
        parentMessageId: userMsgId,
        sender: model,
        text: `Here is a concise first draft for **${title}**. Let me know which section you would like to expand.`,
        isCreatedByUser: false,
        error: false,
        unfinished: false,
        endpoint,
        model,
        tokenCount: compTokens,
        feedback:
          acctIdx % 2 === 0 ? { rating: 'thumbsUp', tag: { key: 'accurate_reliable' } } : undefined,
        createdAt: new Date(at.getTime() + 4000),
        updatedAt: new Date(at.getTime() + 4000),
      },
    ])
    db.transactions.insertMany([
      {
        user: owner._id,
        conversationId,
        tokenType: 'prompt',
        model,
        context: 'message',
        valueKey: model,
        rate: 2.5,
        rawAmount: -promptTokens,
        tokenValue: rawAmount,
        createdAt: at,
        updatedAt: at,
      },
      {
        user: owner._id,
        conversationId,
        tokenType: 'completion',
        model,
        context: 'message',
        valueKey: model,
        rate: 10,
        rawAmount: -compTokens,
        tokenValue: rawAmount * 2,
        createdAt: new Date(at.getTime() + 4000),
        updatedAt: new Date(at.getTime() + 4000),
      },
    ])
  }
  print(`seeded insights demo (${samples.length} conversations)`)
  quit(0)
}

if (ACTION === 'set-share-perms') {
  const allowProjectChats = typeof SHARE_CHATS === 'undefined' || SHARE_CHATS !== '0'
  db.roles.updateOne(
    { name: 'USER' },
    {
      $set: {
        'permissions.PEOPLE_PICKER.VIEW_USERS': true,
        'permissions.PEOPLE_PICKER.VIEW_GROUPS': true,
        'permissions.PEOPLE_PICKER.VIEW_ROLES': true,
        'permissions.SHARED_LINKS.CREATE': true,
        'permissions.SHARED_LINKS.SHARE': true,
        'permissions.SHARED_LINKS.SHARE_PUBLIC': true,
        'permissions.PROJECTS.USE': true,
        'permissions.PROJECTS.CREATE': true,
        'permissions.PROJECTS.SHARE': true,
        'permissions.PROJECTS.SHARE_GROUPS': true,
        'permissions.PROJECTS.SHARE_PUBLIC': true,
        'permissions.PROJECTS.SHARE_CHATS': allowProjectChats,
        'permissions.PROMPTS.SHARE': true,
        'permissions.PROMPTS.SHARE_GROUPS': true,
        'permissions.PROMPTS.SHARE_PUBLIC': true,
        'permissions.AGENTS.SHARE': true,
        'permissions.AGENTS.SHARE_GROUPS': true,
        'permissions.AGENTS.SHARE_PUBLIC': true,
        'permissions.SKILLS.SHARE': true,
        'permissions.SKILLS.SHARE_GROUPS': true,
        'permissions.SKILLS.SHARE_PUBLIC': true,
      },
    },
  )
  print(`set-share-perms shareChats=${allowProjectChats}`)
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

if (ACTION === 'compacted-chat') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  const userId = String(user._id)
  // A few minutes back, so no message is dated in the future and this chat stays on top.
  const at = new Date(Date.now() - 3 * 60 * 1000)
  const conversationId = crypto.randomUUID()
  const questionId = crypto.randomUUID()
  const replyId = crypto.randomUUID()
  const summary = [
    '## Launch plan so far',
    '',
    '- Audience: people who signed up on **our website**',
    '- Tone: short and friendly, one topic per issue',
    '- Open question: which day to send it',
    '',
    '| Step | Owner | Status |',
    '| --- | --- | --- |',
    '| Write the first issue | Alex | Done |',
    '| Set up the sign-up form | Sam | In progress |',
    '| Send a test email | Alex | Not started |',
  ].join('\n')
  const reply = {
    conversationId,
    user: userId,
    sender: 'GPT-4o',
    isCreatedByUser: false,
    error: false,
    unfinished: false,
    endpoint: 'openAI',
    model: 'gpt-4o',
  }
  db.conversations.insertOne({
    conversationId,
    title: 'Plan the newsletter launch',
    user: userId,
    endpoint: 'openAI',
    model: 'gpt-4o',
    messages: [],
    tags: [SEED_TAG],
    isTemporary: false,
    isArchived: false,
    createdAt: at,
    updatedAt: at,
  })
  db.messages.insertMany([
    {
      messageId: questionId,
      conversationId,
      user: userId,
      parentMessageId: '00000000-0000-0000-0000-000000000000',
      sender: 'User',
      text: 'Help me plan the launch of our monthly newsletter.',
      isCreatedByUser: true,
      error: false,
      unfinished: false,
      createdAt: at,
      updatedAt: at,
    },
    {
      ...reply,
      messageId: replyId,
      parentMessageId: questionId,
      text: 'Start with three steps: write the first issue, set up a sign-up form, and send a test email to yourself.',
      createdAt: new Date(at.getTime() + 5000),
      updatedAt: new Date(at.getTime() + 5000),
    },
    {
      ...reply,
      messageId: crypto.randomUUID(),
      parentMessageId: replyId,
      text: '',
      content: [
        {
          type: 'summary',
          content: [{ type: 'text', text: summary }],
          tokenCount: 118,
          provider: 'openAI',
          model: 'gpt-4o-mini',
          initiatedBy: 'user',
          boundary: { messageId: replyId, contentIndex: 0 },
        },
      ],
      createdAt: new Date(at.getTime() + 60000),
      updatedAt: new Date(at.getTime() + 60000),
    },
  ])
  print(`COMPACTED_CONVERSATION=${conversationId}`)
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

if (ACTION === 'set-role') {
  if (!user || typeof ROLE === 'undefined' || !ROLE) {
    print(`ERROR: set-role needs ROLE and an existing account (${GUIDE_EMAIL})`)
    quit(1)
  }
  db.users.updateOne({ _id: user._id }, { $set: { role: ROLE } })
  print(`set-role ${GUIDE_EMAIL} ${ROLE}`)
  quit(0)
}

if (ACTION === 'share-skill') {
  const teammate = db.users.findOne({ email: DEMO_TEAMMATE_EMAIL })
  const viewer = db.accessroles.findOne({ accessRoleId: 'skill_viewer' })
  const skill =
    user && typeof SKILL_NAME !== 'undefined'
      ? db.skills.findOne({ author: user._id, name: SKILL_NAME })
      : null
  if (!teammate || !viewer || !skill) {
    print('ERROR: share-skill needs SKILL_NAME, the teammate (SHARE_PERMS) and the viewer role')
    quit(1)
  }
  db.skills.updateOne(
    { _id: skill._id },
    { $set: { author: teammate._id, authorName: teammate.name } },
  )
  const owner = db.aclentries.findOne({
    resourceType: 'skill',
    resourceId: skill._id,
    principalId: user._id,
  })
  const { _id, ...entry } = owner
  db.aclentries.insertOne({ ...entry, principalId: teammate._id })
  db.aclentries.updateOne(
    { _id },
    { $set: { roleId: viewer._id, permBits: viewer.permBits, grantedBy: teammate._id } },
  )
  print(`shared ${SKILL_NAME}`)
  quit(0)
}

if (ACTION === 'schedules-due') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  db.schedules.updateMany({ user: user._id, enabled: true }, { $set: { nextRunAt: new Date() } })
  print(`schedules-due ${GUIDE_EMAIL}`)
  quit(0)
}

if (ACTION === 'schedule-overdue') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  const overdue = db.schedules.updateOne(
    { user: user._id, name: SCHEDULE_NAME, enabled: true },
    { $set: { nextRunAt: new Date(Date.now() - 70 * 60 * 1000) } },
  )
  if (overdue.matchedCount !== 1) {
    print(`ERROR: no active schedule named ${SCHEDULE_NAME}`)
    quit(1)
  }
  print(`schedule-overdue ${SCHEDULE_NAME}`)
  quit(0)
}

if (ACTION === 'event-grant-expired') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  const past = Date.now() - 60 * 60 * 1000
  const expired = db.agenteventsubscriptions.updateMany(
    { user: user._id, grant: { $exists: true } },
    {
      $set: {
        'grant.grantedAtMs': past - 168 * 60 * 60 * 1000,
        'grant.absoluteExpiresAtMs': past,
      },
    },
  )
  if (expired.matchedCount === 0) {
    print(`ERROR: no event subscription with a grant for ${GUIDE_EMAIL}`)
    quit(1)
  }
  print(`event-grant-expired ${expired.modifiedCount}`)
  quit(0)
}

if (ACTION === 'seed-banner') {
  const now = new Date()
  const message =
    typeof BANNER_MESSAGE !== 'undefined' && BANNER_MESSAGE
      ? BANNER_MESSAGE
      : 'Scheduled maintenance is planned for Sunday, 2:00-6:00 AM UTC. Save your work beforehand.'
  db.banners.deleteMany({ bannerId: 'docs-guide-demo-banner' })
  // Hide any pre-existing banners while the demo banner is up, then restore them on clear-banner.
  db.banners.updateMany(
    { type: 'banner', bannerId: { $ne: 'docs-guide-demo-banner' } },
    { $set: { type: 'docs-guide-stashed-banner' } },
  )
  db.banners.insertOne({
    bannerId: 'docs-guide-demo-banner',
    message,
    displayFrom: new Date(now.getTime() - 60 * 60 * 1000),
    displayTo: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    type: 'banner',
    isPublic: false,
    persistable: false,
    createdAt: now,
    updatedAt: now,
  })
  print('seeded banner')
  quit(0)
}

if (ACTION === 'clear-banner') {
  db.banners.deleteMany({ bannerId: 'docs-guide-demo-banner' })
  db.banners.updateMany({ type: 'docs-guide-stashed-banner' }, { $set: { type: 'banner' } })
  print('cleared banner')
  quit(0)
}

if (ACTION === 'seed-adaptive-skills') {
  if (!user || typeof SKILL_NAME === 'undefined' || !SKILL_NAME) {
    print(`ERROR: seed-adaptive-skills needs SKILL_NAME and an existing account (${GUIDE_EMAIL})`)
    quit(1)
  }
  const skill = db.skills.findOne({ author: user._id, name: SKILL_NAME })
  if (!skill) {
    print(`ERROR: no skill named ${SKILL_NAME} for ${GUIDE_EMAIL}`)
    quit(1)
  }
  const now = new Date()
  const HOUR = 60 * 60 * 1000
  const expiresAt = new Date(now.getTime() + 90 * 24 * HOUR)
  const baseBody =
    '# Release notes\n\nGroup changes into New, Improved, and Fixed.\nLead each item with the user-visible outcome.\n'
  const currentBody =
    '# Release notes\n\nGroup changes into Breaking changes, New, Improved, and Fixed.\nLead each item with the user-visible outcome.\nKeep breaking changes at the top with a short migration step.\n'
  const suggestedBody =
    '# Release notes\n\nGroup changes into Breaking changes, New, Improved, and Fixed.\nLead each item with the user-visible outcome.\nKeep breaking changes at the top with a short migration step.\nEnd with a one-line link to the full changelog.\n'

  const nextVersion = Math.max(2, (skill.version || 1) + 1)
  db.skills.updateOne(
    { _id: skill._id },
    { $set: { body: currentBody, learning: 'automatic', version: nextVersion, updatedAt: now } },
  )
  db.skillrevisions.deleteMany({ skillId: skill._id })
  const convo = db.conversations.findOne({ user: String(user._id) })
  const conversationId = convo ? convo.conversationId : undefined

  db.skillrevisions.insertMany([
    {
      skillId: skill._id,
      attemptId: 'docs-guide-rev-1',
      fromVersion: nextVersion - 1,
      toVersion: nextVersion,
      status: 'committed',
      author: user._id,
      preImage: {
        name: skill.name,
        description: skill.description || '',
        body: baseBody,
        frontmatter: skill.frontmatter || {},
        alwaysApply: Boolean(skill.alwaysApply),
      },
      actor: 'agent',
      userId: user._id,
      conversationId,
      mode: 'automatic',
      title: 'Put breaking changes first',
      reason: 'Users missed breaking changes when they were mixed under Improved.',
      verdict: 'automatic',
      expiresAt,
      createdAt: new Date(now.getTime() - 2 * HOUR),
      updatedAt: new Date(now.getTime() - 2 * HOUR),
    },
    {
      skillId: skill._id,
      attemptId: 'docs-guide-sug-1',
      fromVersion: nextVersion,
      status: 'suggested',
      author: user._id,
      preImage: {
        name: skill.name,
        description: skill.description || '',
        body: currentBody,
        frontmatter: skill.frontmatter || {},
        alwaysApply: Boolean(skill.alwaysApply),
      },
      proposed: {
        name: skill.name,
        description: skill.description || '',
        body: suggestedBody,
        frontmatter: skill.frontmatter || {},
        alwaysApply: Boolean(skill.alwaysApply),
      },
      actor: 'agent',
      userId: user._id,
      conversationId,
      mode: 'automatic',
      title: 'Add a changelog link at the end',
      reason: 'Include a pointer to the full changelog for readers who want every commit.',
      held: 'tainted',
      verdict: 'review',
      expiresAt,
      createdAt: new Date(now.getTime() - 20 * 60 * 1000),
      updatedAt: new Date(now.getTime() - 20 * 60 * 1000),
    },
  ])
  print(`seeded adaptive-skills for ${SKILL_NAME}`)
  quit(0)
}

if (ACTION !== 'seed') {
  print(
    'ERROR: ACTION must be "reset", "seed", "slack-origin", "compacted-chat", "mark-context-reloaded","clear-context-reloaded", "schedules-due", "schedule-overdue", or "set-role"',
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

if (typeof SHARE_PERMS !== 'undefined' && SHARE_PERMS === '1') {
  const allowProjectChats = typeof SHARE_CHATS === 'undefined' || SHARE_CHATS !== '0'
  db.roles.updateOne(
    { name: 'USER' },
    {
      $set: {
        'permissions.PEOPLE_PICKER.VIEW_USERS': true,
        'permissions.PEOPLE_PICKER.VIEW_GROUPS': true,
        'permissions.PEOPLE_PICKER.VIEW_ROLES': true,
        'permissions.SHARED_LINKS.CREATE': true,
        'permissions.SHARED_LINKS.SHARE': true,
        'permissions.SHARED_LINKS.SHARE_PUBLIC': true,
        'permissions.PROJECTS.USE': true,
        'permissions.PROJECTS.CREATE': true,
        'permissions.PROJECTS.SHARE': true,
        'permissions.PROJECTS.SHARE_GROUPS': true,
        'permissions.PROJECTS.SHARE_PUBLIC': true,
        'permissions.PROJECTS.SHARE_CHATS': allowProjectChats,
        'permissions.PROMPTS.SHARE': true,
        'permissions.PROMPTS.SHARE_GROUPS': true,
        'permissions.PROMPTS.SHARE_PUBLIC': true,
        'permissions.AGENTS.SHARE': true,
        'permissions.AGENTS.SHARE_GROUPS': true,
        'permissions.AGENTS.SHARE_PUBLIC': true,
        'permissions.SKILLS.SHARE': true,
        'permissions.SKILLS.SHARE_GROUPS': true,
        'permissions.SKILLS.SHARE_PUBLIC': true,
      },
    },
  )
  const existingTeammate = db.users.findOne({ email: DEMO_TEAMMATE_EMAIL })
  if (!existingTeammate) {
    db.users.insertOne({
      name: 'Sam Rivera',
      username: 'samrivera',
      email: DEMO_TEAMMATE_EMAIL,
      emailVerified: true,
      provider: 'local',
      role: 'USER',
      nameTokens: ['sam', 'rivera'],
      emailTokens: ['sam@example.com', 'sam', 'example', 'com'],
      usernameTokens: ['samrivera'],
      createdAt: now,
      updatedAt: now,
    })
  }
  const existingGroup = db.groups.findOne({ name: DEMO_GROUP_NAME, source: 'local' })
  if (!existingGroup) {
    db.groups.insertOne({
      name: DEMO_GROUP_NAME,
      description: 'Product design and research team',
      email: 'design@example.com',
      memberIds: [],
      source: 'local',
      nameTokens: ['design', 'team'],
      emailTokens: ['design@example.com', 'design', 'example', 'com'],
      createdAt: now,
      updatedAt: now,
    })
  }
}

print(`seeded ${conversations.length} conversations`)
print(`FIRST_CONVERSATION=${conversations[0].conversationId}`)
print(`SECOND_CONVERSATION=${conversations[1].conversationId}`)
