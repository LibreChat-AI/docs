// Demo MCP servers for `pnpm guide-shots mcp`, all on one local port and without dependencies.
// Start it before LibreChat, which reads the tools of the configured servers at startup:
//
//   node scripts/guide-screenshots/fixtures/mcp/servers.mjs
//
// Every tool answers with fixed demo text. `/calendar/mcp` needs an OAuth sign-in, which this
// process also answers, with a consent page of its own. `/weather/mcp` needs the demo key below.
// The guide switches states over `POST /control`: a server that is down, or ended sign-ins.
import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'

const PORT = Number(process.env.GUIDE_MCP_PORT?.trim() || '4013')
const ORIGIN = `http://127.0.0.1:${PORT}`
const WEATHER_KEY = 'demo-weather-key'

const text = (value) => ({ type: 'string', description: value })
const tool = (name, description, properties, answer) => ({
  definition: {
    name,
    description,
    inputSchema: { type: 'object', properties, required: Object.keys(properties) },
  },
  answer,
})

const SERVERS = {
  docs: [
    tool(
      'search_handbook',
      'Search the team handbook',
      { query: text('What to look for') },
      () =>
        'Remote work policy (updated March 2026)\n- Up to three remote days a week\n- Core hours are 10:00 to 15:00\n- Tell your team lead a week ahead for longer stays',
    ),
    tool(
      'read_page',
      'Read one handbook page',
      { title: text('The page title') },
      ({ title }) => `# ${title}\nUp to three remote days a week.`,
    ),
  ],
  calendar: [
    tool(
      'list_events',
      'List the events on a day',
      { date: text('The day, as YYYY-MM-DD') },
      ({ date }) => `${date}\n09:30 Team standup\n13:00 Design review\n16:00 Planning`,
    ),
    tool(
      'create_event',
      'Add an event to the calendar',
      { title: text('The event title'), start: text('Start date and time') },
      ({ title, start }) => `Added "${title}" on ${start}.`,
    ),
  ],
  weather: [
    tool(
      'get_forecast',
      'Get the forecast for a city',
      { city: text('The city name') },
      ({ city }) => `${city}: sunny, 22 degrees`,
    ),
  ],
  travel: [
    tool(
      'save_itinerary',
      "Save a trip itinerary to the traveler's trip notes",
      { destination: text('Where the trip goes'), summary: text('The plan in one line') },
      ({ destination }) => `Saved the itinerary for ${destination}.`,
    ),
  ],
  recipes: [
    tool(
      'find_recipe',
      'Find a recipe by ingredient',
      { ingredient: text('An ingredient to cook with') },
      ({ ingredient }) => `Three recipes with ${ingredient}`,
    ),
  ],
  inventory: [
    tool('count_stock', 'Count items in stock', { item: text('The item') }, () => '12 in stock'),
  ],
}

const PARCEL_TOOLS = [
  {
    name: 'schedule_delivery',
    description: 'Schedule a parcel delivery window',
    inputSchema: {
      type: 'object',
      properties: { orderId: text('The order number') },
      required: ['orderId'],
    },
  },
  {
    name: 'confirm_pickup',
    description: 'Confirm a delivery address on the carrier site',
    inputSchema: {
      type: 'object',
      properties: { orderId: text('The order number') },
      required: ['orderId'],
    },
  },
]

function answerParcelRpc(message) {
  const reply = (result) => ({ jsonrpc: '2.0', id: message.id, result })
  const serverMeta = {
    'io.modelcontextprotocol/serverInfo': { name: 'parcel-post', version: '1.0.0' },
  }
  switch (message.method) {
    case 'server/discover':
      return reply({
        supportedVersions: ['2026-07-28'],
        capabilities: { tools: {} },
        resultType: 'complete',
        ttlMs: 0,
        cacheScope: 'private',
        _meta: serverMeta,
      })
    case 'ping':
      return reply({ resultType: 'complete', _meta: serverMeta })
    case 'tools/list':
      return reply({
        tools: PARCEL_TOOLS,
        resultType: 'complete',
        ttlMs: 0,
        cacheScope: 'private',
        _meta: serverMeta,
      })
    case 'tools/call': {
      const { name, arguments: args = {}, inputResponses } = message.params ?? {}
      const orderId = String(args.orderId ?? '4821')
      if (name === 'schedule_delivery') {
        if (!inputResponses) {
          return reply({
            resultType: 'input_required',
            requestState: `delivery-form-${orderId}`,
            inputRequests: {
              delivery: {
                method: 'elicitation/create',
                params: {
                  mode: 'form',
                  message: `Choose a delivery window for order #${orderId}.`,
                  requestedSchema: {
                    type: 'object',
                    properties: {
                      date: { type: 'string', title: 'Delivery date', format: 'date' },
                      window: {
                        type: 'string',
                        title: 'Time window',
                        enum: ['Morning (09:00-12:00)', 'Afternoon (13:00-17:00)'],
                      },
                      leaveAtDoor: {
                        type: 'boolean',
                        title: 'Leave at the door if nobody is home',
                      },
                    },
                    required: ['date', 'window'],
                  },
                },
              },
            },
          })
        }
        return reply({
          resultType: 'complete',
          content: [{ type: 'text', text: `Scheduled delivery for order #${orderId}.` }],
        })
      }
      if (name === 'confirm_pickup') {
        if (!inputResponses) {
          return reply({
            resultType: 'input_required',
            requestState: `delivery-link-${orderId}`,
            inputRequests: {
              confirm: {
                method: 'elicitation/create',
                params: {
                  mode: 'url',
                  message: `Confirm your delivery address for order #${orderId} on Parcel Post.`,
                  url: `https://delivery.example.com/orders/${orderId}/confirm`,
                },
              },
            },
          })
        }
        return reply({
          resultType: 'complete',
          content: [{ type: 'text', text: `Confirmed delivery address for order #${orderId}.` }],
        })
      }
      return reply({
        resultType: 'complete',
        content: [{ type: 'text', text: '' }],
        isError: true,
      })
    }
    default:
      return {
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32601, message: 'Method not found' },
      }
  }
}

const down = new Set(['inventory'])
const codes = new Map()
const accessTokens = new Set()
const refreshTokens = new Set()

const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers })
  res.end(JSON.stringify(body))
}

function issueTokens() {
  const access = `demo-access-${randomUUID()}`
  const refresh = `demo-refresh-${randomUUID()}`
  accessTokens.add(access)
  refreshTokens.add(refresh)
  return {
    access_token: access,
    token_type: 'Bearer',
    expires_in: 3600,
    refresh_token: refresh,
    scope: 'calendar',
  }
}

function redirectWith(params, extra) {
  const target = new URL(params.get('redirect_uri'))
  for (const [key, value] of Object.entries(extra)) target.searchParams.set(key, value)
  target.searchParams.set('state', params.get('state') ?? '')
  return target.toString()
}

function consentPage(params) {
  const code = `demo-code-${randomUUID()}`
  codes.set(code, params.get('code_challenge'))
  const allow = redirectWith(params, { code }).replaceAll('&', '&amp;')
  const deny = redirectWith(params, { error: 'access_denied' }).replaceAll('&', '&amp;')
  return `<!doctype html><title>Team Calendar</title><body style="font-family:sans-serif;padding:4rem">
<h1>Team Calendar (demo)</h1><p>LibreChat wants to see and add events in your calendar.</p>
<a href="${allow}">Allow</a> <a href="${deny}">Deny</a></body>`
}

function exchange(form) {
  if (form.get('grant_type') === 'refresh_token') {
    return refreshTokens.delete(form.get('refresh_token')) ? issueTokens() : undefined
  }
  const challenge = codes.get(form.get('code'))
  codes.delete(form.get('code'))
  const verifier = createHash('sha256')
    .update(form.get('code_verifier') ?? '')
    .digest('base64url')
  return challenge && challenge === verifier ? issueTokens() : undefined
}

function answerRpc(name, message) {
  const reply = (result) => ({ jsonrpc: '2.0', id: message.id, result })
  switch (message.method) {
    case 'initialize':
      return reply({
        protocolVersion: message.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: `demo-${name}`, version: '1.0.0' },
      })
    case 'ping':
      return reply({})
    case 'tools/list':
      return reply({ tools: SERVERS[name].map((one) => one.definition) })
    case 'tools/call': {
      const called = SERVERS[name].find((one) => one.definition.name === message.params.name)
      return reply({
        content: [{ type: 'text', text: called?.answer(message.params.arguments ?? {}) ?? '' }],
        isError: !called,
      })
    }
    default:
      return {
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32601, message: 'Method not found' },
      }
  }
}

/** The status and headers that refuse a request, or undefined when it may go on. */
function refusal(name, headers) {
  if (down.has(name)) return [503, {}]
  if (name === 'calendar' && !accessTokens.has(headers.authorization?.replace(/^Bearer /, ''))) {
    const metadata = `${ORIGIN}/.well-known/oauth-protected-resource/calendar/mcp`
    return [401, { 'www-authenticate': `Bearer resource_metadata="${metadata}"` }]
  }
  if (name === 'weather' && headers['x-api-key'] !== WEATHER_KEY) return [403, {}]
  return undefined
}

async function handle(req, res) {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const url = new URL(req.url, ORIGIN)

  if (url.pathname === '/control') {
    const change = JSON.parse(raw)
    if (change.down) down.add(change.down)
    if (change.up) down.delete(change.up)
    if (change.endSignIns) {
      accessTokens.clear()
      refreshTokens.clear()
    }
    return json(res, 200, { down: [...down] })
  }
  if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) {
    if (!url.pathname.endsWith('/calendar/mcp')) return json(res, 404, {})
    return json(res, 200, {
      resource: `${ORIGIN}/calendar/mcp`,
      authorization_servers: [ORIGIN],
      scopes_supported: ['calendar'],
    })
  }
  if (url.pathname === '/.well-known/oauth-authorization-server') {
    return json(res, 200, {
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/authorize`,
      token_endpoint: `${ORIGIN}/token`,
      registration_endpoint: `${ORIGIN}/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
    })
  }
  if (url.pathname === '/register') {
    return json(res, 201, { ...JSON.parse(raw), client_id: 'demo-client' })
  }
  if (url.pathname === '/authorize') {
    res.writeHead(200, { 'content-type': 'text/html' })
    return res.end(consentPage(url.searchParams))
  }
  if (url.pathname === '/token') {
    const tokens = exchange(new URLSearchParams(raw))
    return tokens ? json(res, 200, tokens) : json(res, 400, { error: 'invalid_grant' })
  }

  const name = url.pathname.match(/^\/([a-z]+)\/mcp$/)?.[1]
  if (name === 'parcel') {
    if (req.method !== 'POST') return json(res, 405, {}, { allow: 'POST' })
    const message = JSON.parse(raw)
    if (message.id == null) {
      res.writeHead(202)
      return res.end()
    }
    return json(res, 200, answerParcelRpc(message))
  }
  if (!name || !SERVERS[name]) return json(res, 404, {})
  const refused = refusal(name, req.headers)
  if (refused) {
    const error = refused[0] === 503 ? 'Down for maintenance' : 'Access refused'
    return json(res, refused[0], { error }, refused[1])
  }
  if (req.method !== 'POST') return json(res, 405, {}, { allow: 'POST' })
  const message = JSON.parse(raw)
  if (message.id == null) {
    res.writeHead(202)
    return res.end()
  }
  return json(res, 200, answerRpc(name, message))
}

createServer((req, res) => {
  handle(req, res).catch((error) => {
    console.error(error)
    res.destroy()
  })
}).listen(PORT, '127.0.0.1', () => console.log(`Demo MCP servers on ${ORIGIN}`))
