/**
 * Tool approval: the approval request an Agent shows when an approval hook fails and the call
 * falls back to manual review.
 *
 * Needs the server setup in the README: a `helpdesk` MCP server exposing `update_ticket`, a
 * `toolApproval` block that allows `mcp:helpdesk:*` and lists a hook module that does not load,
 * and an OpenAI-compatible model stub that answers the first turn with an `update_ticket` call.
 */
import type { GuideContext } from './types'
import { freshDemoAccount } from './account'

const HOOK_FAILED = 'Approval policy hook failed; manual approval is required.'

export default async function toolApproval(ctx: GuideContext): Promise<void> {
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
        name: 'Support agent',
        description: 'Answers and updates helpdesk tickets',
        instructions: 'Help the support team manage tickets.',
        provider: 'openAI',
        model: 'gpt-4o-mini',
        tools: ['update_ticket_mcp_helpdesk'],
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
  await page.waitForTimeout(1500)
  await input.fill('Close ticket T-1042, the customer confirmed the fix.')
  await input.press('Enter')

  await page.getByText(HOOK_FAILED).first().waitFor({ timeout: 60_000 })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.waitForTimeout(1000)
  await ctx.shoot('hook-failed')
}
