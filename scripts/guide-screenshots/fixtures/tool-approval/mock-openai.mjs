// Minimal OpenAI-compatible server: the first turn calls the helpdesk tool, later turns answer.
import http from 'node:http'
const port = Number(process.env.MOCK_PORT || 4999)
const send = (res, obj) => {
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify(obj))
}
http
  .createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      console.log('[mock]', req.method, req.url)
      if (req.url.endsWith('/models'))
        return send(res, { object: 'list', data: [{ id: 'gpt-4o-mini', object: 'model' }] })
      if (!req.url.endsWith('/chat/completions')) {
        res.writeHead(404)
        return res.end('{}')
      }
      const json = body ? JSON.parse(body) : {}
      const tool = (json.tools || [])
        .map((t) => t.function?.name)
        .find((n) => n && n.includes('update_ticket'))
      const hasResult = (json.messages || []).some((m) => m.role === 'tool')
      const id = 'chatcmpl-demo'
      const created = Math.floor(Date.now() / 1000)
      const toolCall =
        tool && !hasResult
          ? {
              index: 0,
              id: 'call_demo_1',
              type: 'function',
              function: {
                name: tool,
                arguments: JSON.stringify({
                  ticket_id: 'T-1042',
                  status: 'resolved',
                  note: 'Customer confirmed the fix.',
                }),
              },
            }
          : null
      const text = tool ? (toolCall ? '' : 'Ticket T-1042 is now resolved.') : 'Close ticket T-1042'
      if (!json.stream) {
        return send(res, {
          id,
          object: 'chat.completion',
          created,
          model: json.model,
          choices: [
            {
              index: 0,
              finish_reason: toolCall ? 'tool_calls' : 'stop',
              message: {
                role: 'assistant',
                content: text || null,
                ...(toolCall
                  ? {
                      tool_calls: [
                        { id: toolCall.id, type: 'function', function: toolCall.function },
                      ],
                    }
                  : {}),
              },
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
        })
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const chunk = (delta, finish = null) =>
        res.write(
          `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model: json.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
        )
      chunk({ role: 'assistant', content: '' })
      if (toolCall) {
        chunk({ content: "I'll mark the ticket as resolved." })
        chunk({ tool_calls: [toolCall] })
        chunk({}, 'tool_calls')
      } else {
        chunk({ content: text })
        chunk({}, 'stop')
      }
      res.write(
        `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model: json.model, choices: [], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } })}\n\n`,
      )
      res.end('data: [DONE]\n\n')
    })
  })
  .listen(port, '127.0.0.1', () => console.log('[mock] listening', port))
