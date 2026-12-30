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
 *   schedule-due            make the schedule named SCHEDULE_NAME due now
 *   schedule-overdue        make the schedule named SCHEDULE_NAME 70 minutes overdue, so the
 *                           next pass records that run as missed
 *   event-grant-expired     move the account's event subscription tool access end into the past
 *   set-role                set only the account's role (pass ROLE), without seeding chats
 *   share-skill             hand the account's skill named SKILL_NAME to the demo teammate and
 *                           leave the account as its Viewer, to show a skill shared with someone
 *   artifact-chat           add a conversation referencing an Artifact Library artifact
 *                           (pass ARTIFACT_ID, ARTIFACT_TITLE, optional ARTIFACT_KIND)
 *   mark-artifact-live      mark ARTIFACT_ID as reading live data, so the Share dialog shows
 *                           the live-data notice under Anyone with the link
 *   lock-demo-files         add two demo files with an unfinished file-search upload claim so
 *                           Delete account stops before erasing anything and names the files
 *   tool-rating-doubt       add an agent conversation whose activity group has a doubtful tool
 *                           call rating (1 to look at)
 *   own-secret-needed       hand AGENT_ID and its secrets to the demo teammate, leave the demo
 *                           account as Viewer, and seed a command reply that needs the user's
 *                           own value for REGISTRY_TOKEN
 *   insights-demo           seed multi-day demo conversations, messages, transactions and
 *                           teammates for the Admin Insights dashboard
 *   insights-usage          seed item usage, tool results, and tool call error/rating counts
 *                           for Insights (pass INSIGHTS_ITEMS JSON with agents, prompts, skills)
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

/* global db, GUIDE_EMAIL, ACTION, ROLE, EXTRAS, SHARE_PERMS, SHARE_CHATS, SKILL_NAME, SCHEDULE_NAME, ARTIFACT_ID, ARTIFACT_TITLE, ARTIFACT_KIND, AGENT_ID, AGENT_NAME, DOCS_AGENT_ID, BANNER_MESSAGE, INSIGHTS_ITEMS, print, quit */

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
  for (const name of ['conversations', 'messages', 'presets', 'sharedlinks', 'conversationtags']) {
    db.getCollection(name).deleteMany({ user: userId })
  }
  db.files.deleteMany({ $or: [{ user: userId }, { user: id }] })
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
  const agentDocs = db.agents.find({ author: id }, { _id: 1, id: 1 }).toArray()
  const agentIds = agentDocs.map((agent) => agent._id)
  const agentStringIds = agentDocs.map((agent) => agent.id).filter(Boolean)
  if (agentStringIds.length > 0) {
    db.agentsecrets.deleteMany({ agentId: { $in: agentStringIds } })
    db.ownagentsecrets.deleteMany({ agentId: { $in: agentStringIds } })
  }
  db.ownagentsecrets.deleteMany({ userId })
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
  const connectionIds = db.agenteventconnections
    .find({ createdBy: userId }, { _id: 1 })
    .toArray()
    .map((connection) => connection._id)
  if (connectionIds.length > 0) {
    db.aclentries.deleteMany({ resourceId: { $in: connectionIds } })
    db.agenteventconnections.deleteMany({ _id: { $in: connectionIds } })
  }
  db.agenteventsubscriptions.deleteMany({ user: id })
  db.agenteventwatches.deleteMany({ user: id })
  db.agenteventlogs.deleteMany({ user: id })
  db.agenttriggerdeliveries.deleteMany({ user: id })
  db.integrationaccounts.deleteMany({ user: userId })
  db.schedules.deleteMany({ user: id })
  db.scheduleruns.deleteMany({ user: id })
  db.mcpservers.deleteMany({ author: id })
  db.users.deleteOne({ _id: id })
}

if (ACTION === 'reset') {
  const langfuseIds = db.promptgroups
    .find({ source: 'langfuse', sourceProjectId: 'demo-project' }, { _id: 1 })
    .toArray()
    .map((group) => group._id)
  if (langfuseIds.length > 0) {
    db.aclentries.deleteMany({ resourceId: { $in: langfuseIds } })
    db.promptgroups.deleteMany({ _id: { $in: langfuseIds } })
  }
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

if (ACTION === 'mark-artifact-live') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  if (typeof ARTIFACT_ID === 'undefined' || !ARTIFACT_ID) {
    print('ERROR: pass ARTIFACT_ID')
    quit(1)
  }
  db.artifacts.updateOne({ artifactId: ARTIFACT_ID }, { $set: { isLive: true } })
  db.artifactversions.updateOne(
    { artifactId: ARTIFACT_ID, number: 1 },
    {
      $set: {
        live: {
          calls: JSON.stringify({ pricing: { server: 'catalog', tool: 'list_plans' } }),
          links: [],
        },
      },
    },
  )
  print(`marked live ${ARTIFACT_ID}`)
  quit(0)
}

if (ACTION === 'lock-demo-files') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  const now = new Date()
  const files = [
    { name: 'quarterly-report.pdf', type: 'application/pdf', bytes: 48200 },
    { name: 'budget-2026.csv', type: 'text/csv', bytes: 12400 },
  ]
  db.files.insertMany(
    files.map((item, idx) => {
      const token = `demo-upload-lock-${idx + 1}`
      return {
        user: user._id,
        file_id: crypto.randomUUID(),
        filename: item.name,
        filepath: `/uploads/${item.name}`,
        type: item.type,
        bytes: item.bytes,
        source: 'local',
        embedded: false,
        storageOperations: {
          provisioning: [token],
          searchUploads: [
            {
              token,
              namespace: 'default',
              startedAt: now,
              answered: false,
            },
          ],
        },
        createdAt: now,
        updatedAt: now,
      }
    }),
  )
  print(`locked ${files.length} demo files`)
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
    ...(agentId ? { agent_id: agentId } : { model: 'gpt-6-luna' }),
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
      ...(agentId ? { model: agentId } : { model: 'gpt-6-luna' }),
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
    ...(agentId ? { agent_id: agentId } : { model: 'gpt-6-luna' }),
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
      ...(agentId ? { model: agentId } : { model: 'gpt-6-luna' }),
      createdAt: new Date(at.getTime() + 4000),
      updatedAt: new Date(at.getTime() + 4000),
    },
  ])
  print(`RATED_CONVERSATION=${conversationId}`)
  quit(0)
}

if (ACTION === 'own-secret-needed') {
  const teammate = db.users.findOne({ email: DEMO_TEAMMATE_EMAIL })
  const viewer = db.accessroles.findOne({ accessRoleId: 'agent_viewer' })
  const agent =
    user && typeof AGENT_ID !== 'undefined' && AGENT_ID ? db.agents.findOne({ id: AGENT_ID }) : null
  if (!user || !teammate || !viewer || !agent) {
    print('ERROR: own-secret-needed needs AGENT_ID, the teammate (SHARE_PERMS) and agent_viewer')
    quit(1)
  }
  const userId = String(user._id)
  const teammateId = String(teammate._id)
  const sender =
    typeof AGENT_NAME !== 'undefined' && AGENT_NAME ? AGENT_NAME : agent.name || 'Release Helper'
  db.agents.updateOne({ _id: agent._id }, { $set: { author: teammate._id } })
  db.agentsecrets.updateMany({ agentId: agent.id }, { $set: { setBy: teammateId } })
  const ownerEntry = db.aclentries.findOne({
    resourceType: 'agent',
    resourceId: agent._id,
    principalId: user._id,
  })
  if (ownerEntry) {
    const { _id, ...entry } = ownerEntry
    db.aclentries.insertOne({ ...entry, principalId: teammate._id })
    db.aclentries.updateOne(
      { _id },
      { $set: { roleId: viewer._id, permBits: viewer.permBits, grantedBy: teammate._id } },
    )
  } else {
    db.aclentries.insertOne({
      principalType: 'user',
      principalId: user._id,
      principalModel: 'User',
      resourceType: 'agent',
      resourceId: agent._id,
      permBits: viewer.permBits,
      roleId: viewer._id,
      grantedBy: teammate._id,
      grantedAt: new Date(),
    })
  }
  const at = new Date()
  const conversationId = crypto.randomUUID()
  const userMessageId = crypto.randomUUID()
  const assistantMessageId = crypto.randomUUID()
  db.conversations.insertOne({
    conversationId,
    title: 'Check package registry access',
    user: userId,
    endpoint: 'agents',
    agent_id: agent.id,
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
      text: 'Check whether registry.example.com responds using $REGISTRY_TOKEN.',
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
            id: 'call_own_secret_0',
            stepId: 'step_own_secret_0',
            name: 'bash',
            executor: 'attached_workspace',
            args: JSON.stringify({
              command:
                'curl -sSI -H "Authorization: Bearer $REGISTRY_TOKEN" https://registry.example.com/v2/',
            }),
            output:
              'stdout:\nHTTP/2 401 Unauthorized\n\n[exit code: 1]\n[own secrets needed: REGISTRY_TOKEN. Not set for this command. Add a value.]',
            progress: 1,
            runStepStatus: 'completed',
          },
        },
        {
          type: 'text',
          text: 'The registry returned **401 Unauthorized** because `REGISTRY_TOKEN` is not set on your computer yet. Add your own value below, then ask me to run the check again.',
        },
      ],
      isCreatedByUser: false,
      error: false,
      unfinished: false,
      endpoint: 'agents',
      model: agent.id,
      createdAt: new Date(at.getTime() + 4000),
      updatedAt: new Date(at.getTime() + 4000),
    },
  ])
  print(`OWN_SECRET_CONVERSATION=${conversationId}`)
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
      'gpt-6-luna',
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
      'claude-sonnet-5-6',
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
      'gpt-6.2-sol',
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
      'gpt-6-luna',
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
      'claude-sonnet-5-6',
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
      'gpt-6-luna',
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
      'gpt-6.2-sol',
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
      'gpt-6-luna',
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

if (ACTION === 'insights-usage') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  const items = JSON.parse(typeof INSIGHTS_ITEMS === 'undefined' ? '{}' : INSIGHTS_ITEMS)
  const agents = items.agents || {}
  const prompts = items.prompts || {}
  const skills = items.skills || {}
  const DAY = 86_400_000
  const HOUR = 3_600_000
  const now = new Date()
  const todayMs = Math.floor(now.getTime() / DAY) * DAY
  const utcDay = (daysAgo) => new Date(todayMs - daysAgo * DAY)
  const usedAt = (daysAgo, minutesAgo) =>
    daysAgo === 0
      ? new Date(now.getTime() - minutesAgo * 60_000)
      : new Date(todayMs - daysAgo * DAY + (10 + (minutesAgo % 8)) * HOUR)
  const expires = (day) => new Date(day.getTime() + 90 * DAY)
  const actors = [
    '1111111111111111111111111111111111111111111111111111111111111111',
    '2222222222222222222222222222222222222222222222222222222222222222',
    '3333333333333333333333333333333333333333333333333333333333333333',
    '4444444444444444444444444444444444444444444444444444444444444444',
    '5555555555555555555555555555555555555555555555555555555555555555',
    '6666666666666666666666666666666666666666666666666666666666666666',
  ]

  db.itemusages.deleteMany({ tenantId: null })
  db.usagecoverages.deleteMany({ tenantId: null })

  const since = utcDay(14)
  db.usagecoverages.insertOne({
    tenantId: null,
    since,
    tools: since,
    calls: since,
    retentionDays: 90,
  })

  const rows = []
  const addUsage = (
    kind,
    itemId,
    daysAgo,
    actorIdx,
    uses,
    failed = 0,
    extra = {},
    recencyMin = 18,
  ) => {
    const day = utcDay(daysAgo)
    rows.push({
      tenantId: null,
      kind,
      itemId,
      day,
      actor: kind === 'call' ? '' : actors[actorIdx],
      uses,
      failed,
      ...extra,
      lastUsed: usedAt(daysAgo, recencyMin + actorIdx * 11),
      expiresAt: expires(day),
    })
  }

  // Item usage rows (agents, MCP servers, prompts, skills) across 6 days with varied recency.
  const itemSeries = [
    ['agent', agents.support, [5, 4, 3, 2, 1, 0], [8, 9, 11, 10, 12, 9], 5, 14],
    ['agent', agents.research, [5, 4, 3, 2, 1, 0], [6, 7, 8, 9, 7, 8], 5, 48],
    ['agent', agents.triage, [4, 3, 2, 1], [5, 6, 7, 8], 4, 95],
    ['agent', agents.docs, [4, 2, 1], [4, 6, 6], 3, 180],
    ['mcp', 'config:helpdesk', [5, 4, 3, 2, 1, 0], [6, 6, 8, 7, 8, 7], 5, 22],
    ['mcp', 'config:analytics', [5, 3, 2, 1, 0], [5, 6, 5, 6, 5], 4, 155],
    ['prompt', prompts.release, [5, 4, 2, 1, 0], [5, 4, 6, 5, 6], 5, 72],
    ['prompt', prompts.triage, [4, 3, 2, 1], [4, 5, 5, 6], 4, 120],
    ['prompt', prompts.reply, [3, 2, 1], [4, 5, 5], 3, 190],
    ['skill', skills.sql, [5, 4, 3, 1, 0], [5, 6, 5, 6, 5], 4, 210],
    ['skill', skills.incident, [4, 2, 1], [5, 6, 7], 3, 240],
  ]
  for (const [kind, itemId, days, totals, userCount, recencyMin] of itemSeries) {
    if (!itemId) continue
    for (const [idx, daysAgo] of days.entries()) {
      const total = totals[idx]
      const count = Math.min(userCount, total)
      const base = Math.floor(total / count)
      let rem = total % count
      for (let u = 0; u < count; u++) {
        const share = base + (rem > 0 ? 1 : 0)
        if (rem > 0) rem--
        addUsage(kind, itemId, daysAgo, u, share, 0, {}, recencyMin)
      }
    }
  }

  // Tool call rows (`kind: 'call'`, `actor: ''`) matching LibreChat's findFixes rules:
  // 1. MCP server `helpdesk`: 2 tools failing with `auth` across 3 days (24 of 42 calls),
  //    with earlier clean days so "First on <date>" shows.
  // 2. Built-in `web_search`: `timeout` across 3 days (14 of 68 calls), shared by 2 agents.
  // 3. `Support agent`: unknown tools (`?`) across 3 days (9 of 9 calls).
  // 4. Built-in `file_search`: rated `cut_off` doubts across 3 days (7 of 54 checked).
  const supportId = agents.support
  const researchId = agents.research
  const triageId = agents.triage
  const docsId = agents.docs

  // Helpdesk MCP: list_tickets (24 total, 14 auth) & update_ticket (18 total, 10 auth)
  addUsage('call', `${supportId}/list_tickets_mcp_helpdesk`, 5, 0, 5, 0)
  addUsage('call', `${triageId}/list_tickets_mcp_helpdesk`, 4, 0, 5, 0)
  addUsage('call', `${supportId}/list_tickets_mcp_helpdesk`, 2, 0, 5, 5, { auth: 5 })
  addUsage('call', `${triageId}/list_tickets_mcp_helpdesk`, 1, 0, 5, 5, { auth: 5 })
  addUsage('call', `${supportId}/list_tickets_mcp_helpdesk`, 0, 0, 4, 4, { auth: 4 })

  addUsage('call', `${supportId}/update_ticket_mcp_helpdesk`, 5, 0, 4, 0)
  addUsage('call', `${triageId}/update_ticket_mcp_helpdesk`, 4, 0, 4, 0)
  addUsage('call', `${supportId}/update_ticket_mcp_helpdesk`, 2, 0, 4, 4, { auth: 4 })
  addUsage('call', `${triageId}/update_ticket_mcp_helpdesk`, 1, 0, 3, 3, { auth: 3 })
  addUsage('call', `${supportId}/update_ticket_mcp_helpdesk`, 0, 0, 3, 3, { auth: 3 })

  // Web Search: 68 calls, 14 timeouts starting 3 days ago, balanced across 2 agents
  addUsage('call', `${researchId}/web_search`, 5, 0, 12, 0)
  addUsage('call', `${supportId}/web_search`, 4, 0, 10, 0)
  addUsage('call', `${researchId}/web_search`, 3, 0, 10, 0, { timeout: 4 })
  addUsage('call', `${researchId}/web_search`, 2, 0, 9, 0, { timeout: 2 })
  addUsage('call', `${supportId}/web_search`, 2, 0, 6, 0, { timeout: 2 })
  addUsage('call', `${researchId}/web_search`, 1, 0, 9, 0, { timeout: 2 })
  addUsage('call', `${supportId}/web_search`, 1, 0, 6, 0, { timeout: 2 })
  addUsage('call', `${supportId}/web_search`, 0, 0, 6, 0, { timeout: 2 })

  // Support agent calling tools it does not have (`?`): 9 unstarted across 3 days
  addUsage('call', `${supportId}/?`, 2, 0, 3, 0, { unstarted: 3 })
  addUsage('call', `${supportId}/?`, 1, 0, 3, 0, { unstarted: 3 })
  addUsage('call', `${supportId}/?`, 0, 0, 3, 0, { unstarted: 3 })

  // File Search: 60 calls, 54 rated, 7 cut_off across 2 of 3 agents (shows "2 agents")
  addUsage('call', `${triageId}/file_search`, 4, 0, 10, 0, { rated: 9 })
  addUsage('call', `${researchId}/file_search`, 4, 0, 10, 0, { rated: 9 })
  addUsage('call', `${docsId}/file_search`, 3, 0, 10, 0, { rated: 8 })
  addUsage('call', `${researchId}/file_search`, 2, 0, 10, 0, { rated: 9, cut_off: 2 })
  addUsage('call', `${docsId}/file_search`, 1, 0, 10, 0, { rated: 10, cut_off: 3 })
  addUsage('call', `${researchId}/file_search`, 0, 0, 10, 0, { rated: 9, cut_off: 2 })

  // Tool results rows (`kind: 'tool'`, per actor) matching the exact totals above plus execute_code
  const toolRows = [
    // list_tickets_mcp_helpdesk: 24 uses, 14 failed, 5 users
    ['list_tickets_mcp_helpdesk', 5, 0, 5, 0, {}],
    ['list_tickets_mcp_helpdesk', 4, 1, 5, 0, {}],
    ['list_tickets_mcp_helpdesk', 2, 2, 5, 5, {}],
    ['list_tickets_mcp_helpdesk', 1, 3, 5, 5, {}],
    ['list_tickets_mcp_helpdesk', 0, 4, 4, 4, {}],
    // web_search: 68 uses, 14 timeout, 3 empty, 6 users
    ['web_search', 5, 0, 12, 0, { empty: 1 }],
    ['web_search', 4, 1, 10, 0, {}],
    ['web_search', 3, 2, 10, 0, { empty: 1 }],
    ['web_search', 2, 3, 15, 0, { timeout: 6 }],
    ['web_search', 1, 4, 15, 0, { timeout: 6, empty: 1 }],
    ['web_search', 0, 5, 6, 0, { timeout: 2 }],
    // update_ticket_mcp_helpdesk: 18 uses, 10 failed, 4 users
    ['update_ticket_mcp_helpdesk', 5, 0, 4, 0, {}],
    ['update_ticket_mcp_helpdesk', 4, 1, 4, 0, {}],
    ['update_ticket_mcp_helpdesk', 2, 2, 4, 4, {}],
    ['update_ticket_mcp_helpdesk', 1, 3, 3, 3, {}],
    ['update_ticket_mcp_helpdesk', 0, 0, 3, 3, {}],
    // ? (Unknown tool): 9 uses, 9 unstarted, 3 users
    ['?', 2, 0, 3, 0, { unstarted: 3 }],
    ['?', 1, 1, 3, 0, { unstarted: 3 }],
    ['?', 0, 2, 3, 0, { unstarted: 3 }],
    // execute_code (Code Interpreter): 32 uses, 2 failed, 2 empty, 11 exit, 5 users
    ['execute_code', 4, 0, 7, 1, { exit: 3 }],
    ['execute_code', 3, 1, 6, 0, { empty: 1, exit: 2 }],
    ['execute_code', 2, 2, 7, 1, { exit: 3 }],
    ['execute_code', 1, 3, 6, 0, { empty: 1, exit: 2 }],
    ['execute_code', 0, 4, 6, 0, { exit: 1 }],
    // file_search (File Search): 60 uses, 4 empty, 6 users
    ['file_search', 4, 0, 12, 0, { empty: 1 }],
    ['file_search', 3, 1, 10, 0, {}],
    ['file_search', 2, 2, 10, 0, { empty: 1 }],
    ['file_search', 1, 3, 10, 0, { empty: 1 }],
    ['file_search', 0, 4, 10, 0, { empty: 1 }],
    ['file_search', 0, 5, 8, 0, {}],
  ]
  for (const [toolName, daysAgo, actorIdx, uses, failed, extra] of toolRows) {
    addUsage('tool', toolName, daysAgo, actorIdx, uses, failed, extra)
  }

  db.itemusages.insertMany(rows)
  print(`seeded insights usage (${rows.length} rows)`)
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
    model: 'gpt-6-luna',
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
      model: 'gpt-6-luna',
      createdAt: new Date(at.getTime() + 5000),
      updatedAt: new Date(at.getTime() + 5000),
    },
  ])
  print(`SLACK_CONVERSATION=${conversationId}`)
  quit(0)
}

if (ACTION === 'content-filter') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  const userId = String(user._id)
  const at = new Date()
  const conversationId = crypto.randomUUID()
  const userMessageId = crypto.randomUUID()
  const replyMessageId = crypto.randomUUID()
  db.conversations.insertOne({
    conversationId,
    title: 'Drafting a safety policy',
    user: userId,
    endpoint: 'openAI',
    model: 'gpt-6-luna',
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
      text: 'Write a short summary of our safety review guidelines.',
      isCreatedByUser: true,
      error: false,
      unfinished: false,
      createdAt: at,
      updatedAt: at,
    },
    {
      messageId: replyMessageId,
      conversationId,
      user: userId,
      parentMessageId: userMessageId,
      sender: 'GPT-4o',
      endpoint: 'openAI',
      model: 'gpt-6-luna',
      text: 'Here is a short summary of the review guidelines:\n\n1. **Check the scope** of the policy before publishing.\n2. **Verify edge cases** against the team checklist and',
      isCreatedByUser: false,
      error: false,
      unfinished: false,
      finish_reason: 'content_filter',
      createdAt: new Date(at.getTime() + 1000),
      updatedAt: new Date(at.getTime() + 1000),
    },
  ])
  print(`CONTENT_FILTER_CONVO=${conversationId}`)
  quit(0)
}

if (ACTION === 'pull-requests') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  const userId = String(user._id)
  db.messages.deleteMany({ user: userId })
  db.conversations.deleteMany({ user: userId })
  const base = Date.now()
  const rows = [
    {
      title: 'Add rate limiting to the API',
      prompt: 'Add a token bucket rate limiter to the public API routes and open a pull request.',
      reply:
        'I added a token bucket limiter to the public routes, with tests, and opened a pull request for review.',
    },
    {
      title: 'Upgrade the date library',
      prompt: 'Upgrade date-fns to the latest release and fix any breaking imports.',
      reply: 'Updated the date formatting helpers and opened a pull request.',
    },
    {
      title: 'Dark mode for the settings page',
      prompt: 'Update the settings tabs to use semantic color tokens in dark mode.',
      reply: 'Replaced the remaining hardcoded colors and opened a draft pull request.',
    },
    {
      title: 'Fix flaky login test',
      prompt: 'Find why the login redirect test fails intermittently.',
      reply: 'Waited for the config query before asserting the redirect and merged the fix.',
    },
    {
      title: 'Summarize meeting notes',
      prompt: 'Summarize our weekly engineering sync in three bullets.',
      reply: 'Here are the three highlights from the sync.',
    },
  ]
  for (const [index, row] of rows.entries()) {
    const at = new Date(base - index * 60_000)
    const conversationId = crypto.randomUUID()
    const userMsgId = crypto.randomUUID()
    const replyMsgId = crypto.randomUUID()
    db.conversations.insertOne({
      conversationId,
      title: row.title,
      user: userId,
      endpoint: 'openAI',
      model: 'gpt-6-luna',
      messages: [],
      tags: [SEED_TAG],
      isTemporary: false,
      isArchived: false,
      ...(index < 4 ? { codeEnvironmentMode: 'attached' } : {}),
      createdAt: at,
      updatedAt: at,
    })
    db.messages.insertMany([
      {
        messageId: userMsgId,
        conversationId,
        user: userId,
        parentMessageId: '00000000-0000-0000-0000-000000000000',
        sender: 'User',
        text: row.prompt,
        isCreatedByUser: true,
        error: false,
        unfinished: false,
        createdAt: at,
        updatedAt: at,
      },
      {
        messageId: replyMsgId,
        conversationId,
        user: userId,
        parentMessageId: userMsgId,
        sender: 'Coder',
        endpoint: 'openAI',
        model: 'gpt-6-luna',
        text: row.reply,
        isCreatedByUser: false,
        error: false,
        unfinished: false,
        createdAt: new Date(at.getTime() + 1000),
        updatedAt: new Date(at.getTime() + 1000),
      },
    ])
    print(`PR_CONVO_${index + 1}=${conversationId}`)
  }
  quit(0)
}

if (ACTION === 'search-demo') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  const userId = String(user._id)
  db.messages.deleteMany({ user: userId })
  db.conversations.deleteMany({ user: userId })
  const base = Date.now()
  const items = [
    {
      title: 'Docker Image Size Reduction',
      prompt: 'How can I shrink a Docker image size? Answer in two sentences.',
      reply:
        'Use a multi-stage build with a minimal base image such as Alpine or Distroless so build tools stay out of the final image. Combine package install commands into a single layer and remove cache files in the same step.',
    },
    {
      title: 'Docker Compose Postgres Setup',
      prompt: 'How do I use Docker Compose to run Postgres locally? Answer in two sentences.',
      reply:
        'Add a postgres service to compose.yaml with POSTGRES_PASSWORD, a named volume for /var/lib/postgresql/data, and port 5432 mapped to localhost. Start it with docker compose up -d and connect using the configured credentials.',
    },
    {
      title: 'Docker Images vs Containers',
      prompt:
        'What is the difference between a Docker image and a container? Answer in two sentences.',
      reply:
        'A **Docker image** is a read-only, static blueprint (layered filesystem + metadata) used to create containers. A **container** is a running (or stopped) instance of that image, with its own writable layer and isolated process environment.',
    },
    {
      title: 'Node.js Dockerfile Guide',
      prompt: 'How do I write a Dockerfile for a Node.js app? Answer in two sentences.',
      reply:
        'Start from a pinned node:22-alpine image, copy package.json and lockfiles first to cache dependency installs, then copy your source files. Set a non-root USER and define CMD to launch the production entry point.',
    },
  ]
  const out = { conversations: [], messages: [] }
  for (const [index, item] of items.entries()) {
    const at = new Date(base - index * 60_000)
    const conversationId = crypto.randomUUID()
    const userMsgId = crypto.randomUUID()
    const replyMsgId = crypto.randomUUID()
    const convo = {
      conversationId,
      title: item.title,
      user: userId,
      endpoint: 'anthropic',
      model: 'claude-sonnet-5-6',
      messages: [],
      tags: [SEED_TAG],
      isTemporary: false,
      isArchived: false,
      createdAt: at,
      updatedAt: at,
    }
    const userMsg = {
      messageId: userMsgId,
      conversationId,
      user: userId,
      parentMessageId: '00000000-0000-0000-0000-000000000000',
      sender: 'User',
      text: item.prompt,
      isCreatedByUser: true,
      error: false,
      unfinished: false,
      createdAt: at,
      updatedAt: at,
    }
    const replyMsg = {
      messageId: replyMsgId,
      conversationId,
      user: userId,
      parentMessageId: userMsgId,
      sender: 'Claude',
      endpoint: 'anthropic',
      model: 'claude-sonnet-5-6',
      text: item.reply,
      isCreatedByUser: false,
      error: false,
      unfinished: false,
      createdAt: new Date(at.getTime() + 1000),
      updatedAt: new Date(at.getTime() + 1000),
    }
    db.conversations.insertOne(convo)
    db.messages.insertMany([userMsg, replyMsg])
    out.conversations.push(convo)
    out.messages.push({ ...replyMsg, title: item.title }, { ...userMsg, title: item.title })
  }
  print(`SEARCH_DATA=${JSON.stringify(out)}`)
  quit(0)
}

if (ACTION === 'subagents-demo') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  const userId = String(user._id)
  const docsAgentId = typeof DOCS_AGENT_ID === 'undefined' ? '' : DOCS_AGENT_ID
  const at = new Date()
  const conversationId = crypto.randomUUID()
  const userMsgId = crypto.randomUUID()
  const replyMsgId = crypto.randomUUID()
  const toolCallId = 'call_subagent_http3_demo'
  db.conversations.insertOne({
    conversationId,
    title: 'RFC HTTP/3 Publication Year',
    user: userId,
    endpoint: 'agents',
    agent_id: docsAgentId,
    model: 'gpt-6-luna',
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
      user: userId,
      parentMessageId: '00000000-0000-0000-0000-000000000000',
      sender: 'User',
      text: 'Ask your Research Assistant subagent to find which year the first HTTP/3 RFC was published, then give me a one-sentence answer.',
      isCreatedByUser: true,
      error: false,
      unfinished: false,
      createdAt: at,
      updatedAt: at,
    },
    {
      messageId: replyMsgId,
      conversationId,
      user: userId,
      parentMessageId: userMsgId,
      sender: 'Docs Writer',
      endpoint: 'agents',
      model: docsAgentId,
      text: '',
      content: [
        {
          type: 'tool_call',
          tool_call: {
            id: toolCallId,
            name: 'subagent',
            progress: 1,
            args: JSON.stringify({
              subagent_type: 'Research Assistant',
              description:
                'Find and confirm which year the first HTTP/3 RFC was published by the IETF. Please include the RFC number and the exact publication year.',
            }),
            output:
              '### Confirmed: The First HTTP/3 RFC\n\nThe first (and defining) HTTP/3 RFC was officially published by the IETF in **June 2022**.\n\n| Detail | Information |\n| --- | --- |\n| **RFC Number** | RFC 9114 |\n| **Publication Year** | **2022** (June 2022) |\n| **Title** | HTTP/3 |',
          },
        },
        {
          type: 'text',
          text: 'The first HTTP/3 RFC (RFC 9114) was officially published by the IETF in **2022**.',
        },
      ],
      isCreatedByUser: false,
      error: false,
      unfinished: false,
      createdAt: new Date(at.getTime() + 1000),
      updatedAt: new Date(at.getTime() + 1000),
    },
  ])
  print(`SUBAGENT_CONVO=${conversationId}`)
  print(`SUBAGENT_MSG=${replyMsgId}`)
  print(`SUBAGENT_CALL=${toolCallId}`)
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
    model: 'gpt-6-luna',
  }
  db.conversations.insertOne({
    conversationId,
    title: 'Plan the newsletter launch',
    user: userId,
    endpoint: 'openAI',
    model: 'gpt-6-luna',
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
          model: 'gpt-6-luna',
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

if (ACTION === 'schedule-due') {
  if (!user) {
    print(`ERROR: no user ${GUIDE_EMAIL}`)
    quit(1)
  }
  const due = db.schedules.updateOne(
    { user: user._id, name: SCHEDULE_NAME, enabled: true },
    { $set: { nextRunAt: new Date() }, $unset: { retryAt: '', mcpWait: '' } },
  )
  if (due.matchedCount !== 1) {
    print(`ERROR: no active schedule named ${SCHEDULE_NAME}`)
    quit(1)
  }
  print(`schedule-due ${SCHEDULE_NAME}`)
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
    model: 'gpt-6-luna',
    title: 'Plan a team offsite',
    user: 'Help me plan a one-day offsite for a team of eight.',
    assistant:
      'Here is a simple plan:\n\n1. **Morning:** a short kickoff and a review of the last quarter.\n2. **Midday:** lunch somewhere walkable, then a hands-on workshop.\n3. **Afternoon:** two breakout sessions on next quarter’s goals.\n4. **Wrap-up:** agree on three action items and owners.\n\nWant me to draft the invitation too?',
  },
  {
    endpoint: 'anthropic',
    model: 'claude-sonnet-5-6',
    title: 'Summarize meeting notes',
    user: 'Summarize these notes in three bullet points.',
    assistant: 'Sure. Paste the notes and I will keep it to three bullets.',
  },
  {
    endpoint: 'google',
    model: 'gemini-3.8-flash',
    title: 'Draft a welcome email',
    user: 'Draft a short welcome email for a new teammate.',
    assistant: 'Welcome aboard! We are glad you are here...',
  },
  {
    endpoint: 'openAI',
    model: 'gpt-6-luna',
    title: 'Explain SQL joins',
    user: 'Explain inner and left joins with an example.',
    assistant: 'An inner join keeps only matching rows...',
  },
  {
    endpoint: 'anthropic',
    model: 'claude-sonnet-5-6',
    title: 'Weekly meal plan',
    user: 'Suggest a simple vegetarian meal plan for the week.',
    assistant: 'Here is a balanced plan for seven days...',
  },
  {
    endpoint: 'google',
    model: 'gemini-3.8-flash',
    title: 'Ideas for a blog post',
    user: 'Give me five blog post ideas about remote work.',
    assistant: '1. Building rituals across time zones...',
  },
]

const ARCHIVED = [
  {
    endpoint: 'openAI',
    model: 'gpt-6-luna',
    title: 'Trip packing list',
    user: 'Make a packing list for a three-day hiking trip.',
    assistant: 'Here is a compact list, grouped by category...',
  },
  {
    endpoint: 'anthropic',
    model: 'claude-sonnet-5-6',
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
