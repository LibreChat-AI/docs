/**
 * Subagents: completed subagent run row ("Ran agent") and opened subagent
 * activity side panel (`subagent-activity`), captured with the current sidebar.
 *
 * Creates two demo agents through the real API, seeds the parent conversation
 * with a completed `subagent` tool call in MongoDB, and answers the subagent
 * index/thread reads in the browser with demo payloads matching
 * `ParentSubagentIndex` and `SubagentThreadView`.
 */
import { DEMO_USER, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

const OUTPUT_DIR = 'public/images/features/subagents'

export default async function subagents({ page, baseURL, mongoURI, shoot }: GuideContext) {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
  await page.reload()
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })

  const token = await page.evaluate(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    return ((await res.json()) as { token: string }).token
  })

  const createAgent = async (name: string, description: string, instructions: string) =>
    page.evaluate(
      async ({ authToken, name, description, instructions }) => {
        const res = await fetch('/api/agents', {
          method: 'POST',
          headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            description,
            instructions,
            provider: 'openAI',
            model: 'gpt-6-luna',
          }),
        })
        if (!res.ok) throw new Error(`Creating agent "${name}" failed: ${res.status}`)
        return (await res.json()) as { id: string }
      },
      { authToken: token, name, description, instructions },
    )

  const docsAgent = await createAgent(
    'Docs Writer',
    'Writes concise documentation answers and delegates research.',
    'Answer concisely and cite exact RFC numbers when asked.',
  )
  const researchAgent = await createAgent(
    'Research Assistant',
    'Looks up standards and publication dates.',
    'Verify standards and return the RFC number and publication date.',
  )

  const raw = mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'subagents-demo',
    DOCS_AGENT_ID: docsAgent.id,
    RESEARCH_AGENT_ID: researchAgent.id,
  })
  const convoId = /SUBAGENT_CONVO=(\S+)/.exec(raw)?.[1]
  const msgId = /SUBAGENT_MSG=(\S+)/.exec(raw)?.[1]
  const toolCallId = /SUBAGENT_CALL=(\S+)/.exec(raw)?.[1]
  if (!convoId || !msgId || !toolCallId) {
    throw new Error(`Missing subagents-demo output: ${raw}`)
  }

  const threadId = 'thread_research_http3_demo'
  const taskId = 'task_research_http3_demo'
  const nowIso = new Date().toISOString()

  await page.route(`**/api/convos/${convoId}/subagents`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        parentConversationId: convoId,
        children: [
          {
            threadId,
            parentMessageId: msgId,
            parentToolCallId: toolCallId,
            subagentType: researchAgent.id,
            subagentKind: 'agent',
            agentId: researchAgent.id,
            title: 'Research Assistant',
            origin: 'tool',
            status: 'completed',
            updatedAt: nowIso,
            latestTaskId: taskId,
            tasks: [{ taskId, status: 'completed', createdAt: nowIso, startedAt: nowIso }],
            tasksTruncated: false,
          },
        ],
        childrenTruncated: false,
      }),
    }),
  )

  const childPrompt =
    'Find and confirm which year the first HTTP/3 RFC was published by the IETF. Please include the RFC number and the exact publication year.'
  const childAnswer =
    '### Confirmed: The First HTTP/3 RFC\n\nThe first (and defining) HTTP/3 RFC was officially published by the IETF in **June 2022**.\n\n| Detail | Information |\n| --- | --- |\n| **RFC Number** | RFC 9114 |\n| **Publication Year** | **2022** (June 2022) |\n| **Title** | HTTP/3 |'

  await page.route(`**/api/convos/${convoId}/subagents/${threadId}*`, async (route) => {
    const url = route.request().url()
    if (url.includes('/messages')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ messages: [], earlier: null }),
      })
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        threadId,
        parentConversationId: convoId,
        parentMessageId: msgId,
        parentToolCallId: toolCallId,
        subagentType: researchAgent.id,
        subagentKind: 'agent',
        agentId: researchAgent.id,
        title: 'Research Assistant',
        status: 'completed',
        activity: [
          {
            type: 'tool',
            toolCallId: 'call_web_search_demo',
            name: 'web_search',
            input: JSON.stringify({ query: 'IETF first HTTP/3 RFC number publication year' }),
            output: JSON.stringify({
              results: [
                {
                  title: 'RFC 9114 - HTTP/3',
                  link: 'https://datatracker.ietf.org/doc/html/rfc9114',
                  snippet:
                    'RFC 9114 (HTTP/3) was published by the IETF in June 2022 as a Proposed Standard.',
                },
              ],
            }),
            status: 'completed',
          },
        ],
        activityTruncated: false,
        turns: [
          {
            taskId,
            trigger: {
              kind: 'parent_dispatch',
              summary: childPrompt,
              createdAt: nowIso,
            },
            status: 'completed',
            activity: [
              {
                type: 'tool',
                toolCallId: 'call_web_search_demo',
                name: 'web_search',
                input: JSON.stringify({ query: 'IETF first HTTP/3 RFC number publication year' }),
                output: JSON.stringify({
                  results: [
                    {
                      title: 'RFC 9114 - HTTP/3',
                      link: 'https://datatracker.ietf.org/doc/html/rfc9114',
                      snippet:
                        'RFC 9114 (HTTP/3) was published by the IETF in June 2022 as a Proposed Standard.',
                    },
                  ],
                }),
                status: 'completed',
              },
            ],
            activityTruncated: false,
            messages: [
              {
                messageId: 'child_msg_user_1',
                parentMessageId: null,
                role: 'user',
                text: childPrompt,
                createdAt: nowIso,
              },
              {
                messageId: 'child_msg_asst_1',
                parentMessageId: 'child_msg_user_1',
                role: 'assistant',
                text: childAnswer,
                createdAt: nowIso,
              },
            ],
          },
        ],
        messages: [
          {
            messageId: 'child_msg_user_1',
            parentMessageId: null,
            role: 'user',
            text: childPrompt,
            createdAt: nowIso,
          },
          {
            messageId: 'child_msg_asst_1',
            parentMessageId: 'child_msg_user_1',
            role: 'assistant',
            text: childAnswer,
            createdAt: nowIso,
          },
        ],
        historyTruncated: false,
        updatedAt: nowIso,
      }),
    })
  })

  await page.goto(`${baseURL}/c/${convoId}`)
  await page.getByText('RFC 9114').first().waitFor({ timeout: 30_000 })
  const ranButton = page.getByRole('button', { name: /Ran agent|Research Assistant/i }).first()
  await ranButton.waitFor({ timeout: 20_000 })
  await ranButton.click()
  await page.waitForTimeout(500)
  const childCard = page.getByRole('button', { name: /Research Assistant/i }).first()
  if (await childCard.isVisible().catch(() => false)) {
    await childCard.click()
  }
  await page.getByText('Confirmed: The First HTTP/3 RFC').waitFor({ timeout: 20_000 })
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(800)
  await shoot('subagent-activity', { outputDir: OUTPUT_DIR })
}
