import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
const server = new McpServer({ name: 'helpdesk', version: '1.0.0' })
server.tool(
  'update_ticket',
  'Update the status of a support ticket',
  { ticket_id: z.string(), status: z.string(), note: z.string().optional() },
  async ({ ticket_id, status }) => ({
    content: [{ type: 'text', text: `Ticket ${ticket_id} set to ${status}` }],
  }),
)
await server.connect(new StdioServerTransport())
