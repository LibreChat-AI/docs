/**
 * Azure AI Search: an agent answering a question with the built-in Azure AI Search tool.
 *
 * Expects LibreChat configured with an OpenAI-compatible stand-in model and a local or test
 * Azure AI Search endpoint (`AZURE_AI_SEARCH_SERVICE_ENDPOINT`, `AZURE_AI_SEARCH_INDEX_NAME`,
 * `AZURE_AI_SEARCH_API_KEY`).
 */
import type { GuideContext } from './types'
import { freshDemoAccount } from './account'

export default async function azureAiSearch(ctx: GuideContext): Promise<void> {
  const { page, baseURL } = ctx
  await freshDemoAccount(ctx)

  const agentId = await page.evaluate(async () => {
    const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    const { token } = (await refresh.json()) as { token: string }
    const created = await fetch('/api/agents', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Hotel Index Agent',
        description: 'Searches the demo hotel catalog in Azure AI Search.',
        instructions: 'Use Azure AI Search to answer hotel questions.',
        provider: 'openAI',
        model: 'gpt-4o-mini',
        tools: ['azure-ai-search'],
      }),
    })
    if (!created.ok) {
      throw new Error(`Creating the demo agent failed: ${created.status} ${await created.text()}`)
    }
    return ((await created.json()) as { id: string }).id
  })

  await page.goto(`${baseURL}/c/new?agent_id=${agentId}`)
  const input = page.getByTestId('text-input')
  await input.waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1200)
  await input.fill('Find quiet hotels in the index.')
  await input.press('Enter')

  await page.getByText('Harbor View Inn').first().waitFor({ timeout: 60_000 })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.waitForTimeout(1000)
  await ctx.shoot('chat-with-azure-ai-search', { outputDir: 'public/images/azure-ai-search' })
}
