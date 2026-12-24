/**
 * A local OpenID provider for the background sign-in screenshots. It signs in one demo person
 * without asking anything, so no real identity provider or account is involved.
 *
 *   openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj /CN=localhost \
 *     -addext subjectAltName=DNS:localhost -keyout key.pem -out cert.pem
 *   IDENTITY_KEY=key.pem IDENTITY_CERT=cert.pem node identity.mjs
 *
 * LibreChat only talks to a provider over HTTPS, so it needs `NODE_EXTRA_CA_CERTS=cert.pem`. The
 * capture's browser accepts the certificate as it is.
 */
import { createPublicKey, createSign, generateKeyPairSync, randomUUID } from 'node:crypto'
import { createServer } from 'node:https'
import { readFileSync } from 'node:fs'

const PORT = Number(process.env.IDENTITY_PORT ?? 4014)
const ISSUER = `https://localhost:${PORT}`
const PERSON = {
  sub: 'demo-alex',
  email: 'alex@example.com',
  email_verified: true,
  given_name: 'Alex',
  family_name: 'Demo',
}

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = {
  ...createPublicKey(privateKey).export({ format: 'jwk' }),
  kid: 'demo',
  use: 'sig',
  alg: 'RS256',
}
const nonces = new Map()

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

function sign(claims) {
  const body = `${encode({ alg: 'RS256', typ: 'JWT', kid: 'demo' })}.${encode(claims)}`
  return `${body}.${createSign('RSA-SHA256').update(body).sign(privateKey, 'base64url')}`
}

function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(value))
}

async function provider(req, res) {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const { pathname, searchParams } = new URL(req.url, ISSUER)
  if (pathname === '/authorize') return authorize(res, searchParams)
  if (pathname === '/.well-known/openid-configuration') {
    return json(res, 200, {
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/authorize`,
      token_endpoint: `${ISSUER}/token`,
      userinfo_endpoint: `${ISSUER}/userinfo`,
      revocation_endpoint: `${ISSUER}/revoke`,
      jwks_uri: `${ISSUER}/jwks`,
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      scopes_supported: ['openid', 'profile', 'email', 'offline_access'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
    })
  }
  if (pathname === '/jwks') return json(res, 200, { keys: [jwk] })
  if (pathname === '/userinfo') return json(res, 200, PERSON)
  if (pathname === '/revoke') return json(res, 200, {})
  if (pathname === '/token') {
    const nonce = nonces.get(new URLSearchParams(raw).get('code'))
    const now = Math.floor(Date.now() / 1000)
    const claims = { iss: ISSUER, aud: 'librechat', iat: now, exp: now + 3600, ...PERSON }
    return json(res, 200, {
      token_type: 'Bearer',
      expires_in: 3600,
      access_token: sign(claims),
      id_token: sign(nonce ? { ...claims, nonce } : claims),
      refresh_token: randomUUID(),
    })
  }
  json(res, 404, {})
}

/** Signs the demo person in at once and sends the browser back. */
function authorize(res, searchParams) {
  const code = randomUUID()
  if (searchParams.get('nonce')) nonces.set(code, searchParams.get('nonce'))
  const back = new URL(searchParams.get('redirect_uri'))
  back.searchParams.set('code', code)
  if (searchParams.get('state')) back.searchParams.set('state', searchParams.get('state'))
  res.writeHead(302, { location: back.href })
  res.end()
}

createServer(
  { key: readFileSync(process.env.IDENTITY_KEY), cert: readFileSync(process.env.IDENTITY_CERT) },
  provider,
).listen(PORT, 'localhost', () => console.log(`Demo identity provider on ${ISSUER}`))
