// Zero-dependency stdio MCP server for `GUIDE_STEPS=tool-notes pnpm guide-shots agents`.
// Exposes three tools so the real LibreChat runtime writes `empty result`, `timed out`,
// and (via `defer_loading` + `tool_search`) `nothing found` in one reply.
import { createInterface } from 'node:readline'

const TOOLS = [
  {
    name: 'list_bookings',
    description: 'List saved trip bookings for a city',
    inputSchema: {
      type: 'object',
      properties: { city: { type: 'string', description: 'City name' } },
      required: ['city'],
    },
  },
  {
    name: 'fetch_weather',
    description: 'Fetch the live weather forecast for a city',
    inputSchema: {
      type: 'object',
      properties: { city: { type: 'string', description: 'City name' } },
      required: ['city'],
    },
  },
  {
    name: 'archive_notes',
    description: 'Archive old trip notes',
    inputSchema: {
      type: 'object',
      properties: { trip: { type: 'string', description: 'Trip name' } },
      required: ['trip'],
    },
  },
]

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  if (!line.trim()) return
  let msg
  try {
    msg = JSON.parse(line)
  } catch {
    return
  }
  if (msg.id == null) return

  if (msg.method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        protocolVersion: msg.params?.protocolVersion || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'trip-notes', version: '1.0.0' },
      },
    })
    return
  }
  if (msg.method === 'ping') {
    send({ jsonrpc: '2.0', id: msg.id, result: {} })
    return
  }
  if (msg.method === 'tools/list') {
    send({ jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS } })
    return
  }
  if (msg.method === 'tools/call') {
    const name = msg.params?.name
    if (name === 'list_bookings') {
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: { content: [{ type: 'text', text: '[]' }] },
      })
      return
    }
    if (name === 'fetch_weather') {
      // Deliberately exceeds the short MCP server timeout in librechat-tool-notes.yaml
      // so LibreChat records a genuine timeout (`timed out`).
      setTimeout(() => {
        send({
          jsonrpc: '2.0',
          id: msg.id,
          result: { content: [{ type: 'text', text: 'Lisbon: sunny, 22 C' }] },
        })
      }, 6000)
      return
    }
    if (name === 'archive_notes') {
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: { content: [{ type: 'text', text: 'Archived.' }] },
      })
      return
    }
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true },
    })
    return
  }
  send({
    jsonrpc: '2.0',
    id: msg.id,
    error: { code: -32601, message: 'Method not found' },
  })
})
