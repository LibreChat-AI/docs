// MCP server for `pnpm guide-shots agents`: one tool that pretends to save a trip itinerary.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
const server = new McpServer({ name: 'travel', version: '1.0.0' })
server.tool(
  'save_itinerary',
  "Save a trip itinerary to the traveler's trip notes",
  { destination: z.string(), days: z.number(), summary: z.string() },
  async ({ destination, days }) => ({
    content: [{ type: 'text', text: `Saved a ${days}-day itinerary for ${destination}` }],
  }),
)
await server.connect(new StdioServerTransport())
