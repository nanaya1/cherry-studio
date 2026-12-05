import { shell } from 'electron'
import * as z from 'zod'

import { LoopbackCallbackTransport } from '@main/services/oauth/runtime/LoopbackCallbackTransport'
import { PkceOAuthClient } from '@main/services/oauth/runtime/PkceOAuthClient'

const callbackPort = 29874
const callbackPath = '/oauth/callback'
const callbackUri = `http://127.0.0.1:${callbackPort}${callbackPath}`
const transport = new LoopbackCallbackTransport({
  hosts: ['127.0.0.1'],
  port: callbackPort,
  path: callbackPath,
  redirectUri: callbackUri
})
const oauthTimeout = 10 * 60_000
const networkTimeout = 30_000

const tokenResponse = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  token_type: z.literal('Bearer'),
  expires_in: z.number().int().positive()
})

const credentialSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number().int().positive(),
  origin: z.string(),
  clientId: z.string().min(1),
  refreshPending: z.literal(true).optional()
})

export type PersonalOAuthCredential = z.infer<typeof credentialSchema>

const identitySchema = z.object({
  id: z.number().int().positive(),
  serverInstanceId: z.string().trim().min(1),
  username: z.string().trim().min(1),
  showName: z.string().nullish()
})

export interface PersonalOAuthSession {
  credential: PersonalOAuthCredential
  serverInstanceId: string
  userId: string
  username: string
  displayName: string
}

export class PersonalOAuthExpiredError extends Error {}

export function personalAccountEndpoint(): string {
  const endpoint = new URL(import.meta.env.MAIN_VITE_ORG_SERVER_BASE_URL?.trim() ?? '')
  const isInternalHttp =
    endpoint.protocol === 'http:' &&
    (endpoint.hostname === '127.0.0.1' || endpoint.origin === 'http://10.88.40.144:8082')
  if (endpoint.protocol !== 'https:' && !isInternalHttp) {
    throw new Error('Personal account authentication requires HTTPS')
  }
  return endpoint.origin
}

function oauthConfig() {
  const clientId = import.meta.env.MAIN_VITE_PERSONAL_OAUTH_CLIENT_ID?.trim()
  if (!clientId) throw new Error('Cowork OAuth client is unavailable')
  return { origin: personalAccountEndpoint(), clientId }
}

export function parsePersonalOAuthCredential(value: string): PersonalOAuthCredential | null {
  try {
    const credential = credentialSchema.parse(JSON.parse(value))
    const config = oauthConfig()
    return credential.origin === config.origin && credential.clientId === config.clientId ? credential : null
  } catch {
    return null
  }
}

async function requestTokens(
  config: ReturnType<typeof oauthConfig>,
  params: Record<string, string>,
  signal: AbortSignal
): Promise<PersonalOAuthCredential> {
  const response = await fetch(`${config.origin}/oauth2/token`, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.clientId, ...params }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(networkTimeout)])
  })
  if (!response.ok) {
    const result = await response.json().catch(() => null)
    if (params.grant_type === 'refresh_token' && response.status === 400 && result?.error === 'invalid_grant') {
      throw new PersonalOAuthExpiredError('Cowork session expired')
    }
    throw new Error(`Cowork OAuth token request failed (${response.status})`)
  }
  const tokens = tokenResponse.parse(await response.json())
  return {
    origin: config.origin,
    clientId: config.clientId,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: Date.now() + tokens.expires_in * 1000
  }
}

export function refreshPersonalOAuthCredential(credential: PersonalOAuthCredential) {
  return requestTokens(
    credential,
    { grant_type: 'refresh_token', refresh_token: credential.refreshToken },
    AbortSignal.timeout(networkTimeout)
  )
}

export async function revokePersonalOAuthCredential(credential: PersonalOAuthCredential): Promise<void> {
  await fetch(`${credential.origin}/oauth2/revoke`, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: credential.clientId,
      token: credential.refreshToken,
      token_type_hint: 'refresh_token'
    }),
    signal: AbortSignal.timeout(5_000)
  })
}

interface Attempt {
  id: string
  url: string
  verifier: string
  config: ReturnType<typeof oauthConfig>
  controller: AbortController
  phase: 'waiting' | 'authorizing' | 'activating'
}

let attempt: Attempt | undefined
let lastError: 'failed' | 'denied' | 'timeout' | null = null

export function getPersonalOAuthStatus() {
  return { attemptId: attempt?.id ?? null, phase: attempt?.phase ?? 'idle', error: lastError } as const
}

export function cancelPersonalOAuth(attemptId: string): boolean {
  const active = attempt
  if (!active || active.id !== attemptId || active.phase === 'activating') return false
  attempt = undefined
  active.controller.abort()
  transport.close()
  return true
}

export async function startPersonalOAuth(activate: (session: PersonalOAuthSession) => Promise<boolean>) {
  if (attempt?.phase === 'activating') throw new Error('Cowork account is activating')
  if (attempt) cancelPersonalOAuth(attempt.id)

  const config = oauthConfig()
  const client = new PkceOAuthClient({
    clientId: config.clientId,
    authorizeUrl: `${config.origin}/oauth2/authorize`,
    tokenUrl: `${config.origin}/oauth2/token`,
    redirectUri: callbackUri,
    scope: 'profile client:model:read'
  })
  const request = client.createAuthorizationRequest()
  const active: Attempt = {
    id: request.state,
    url: request.authUrl,
    verifier: request.codeVerifier,
    config,
    controller: new AbortController(),
    phase: 'waiting'
  }
  if (!transport.tryAcquire()) throw new Error('Cowork OAuth callback is busy')
  attempt = active
  lastError = null
  const timeout = setTimeout(() => {
    if (cancelPersonalOAuth(active.id)) lastError = 'timeout'
  }, oauthTimeout)
  timeout.unref()
  active.controller.signal.addEventListener('abort', () => clearTimeout(timeout), { once: true })
  const code = transport.waitForAuthorizationCode(active.id, active.controller.signal)
  void finishPersonalOAuth(active, code, activate)
  await transport.ready
  if (attempt !== active) throw new Error('Cowork sign-in was superseded')
  void shell.openExternal(active.url).catch(() => {
    // The pending URL stays available when the system browser fails to start.
  })
  return { attemptId: active.id, authorizationUrl: active.url }
}

async function finishPersonalOAuth(
  active: Attempt,
  codeResult: Promise<string>,
  activate: (session: PersonalOAuthSession) => Promise<boolean>
): Promise<void> {
  let credential: PersonalOAuthCredential | undefined
  let activated = false
  try {
    const code = await codeResult
    if (attempt !== active || active.controller.signal.aborted) return
    active.phase = 'authorizing'
    transport.close()
    const signal = active.controller.signal
    credential = await requestTokens(
      active.config,
      { grant_type: 'authorization_code', code, code_verifier: active.verifier, redirect_uri: callbackUri },
      signal
    )
    const response = await fetch(`${active.config.origin}/api/user/self`, {
      redirect: 'error',
      headers: { Authorization: `Bearer ${credential.accessToken}` },
      signal: AbortSignal.any([signal, AbortSignal.timeout(networkTimeout)])
    })
    if (!response.ok) throw new Error('Could not verify Cowork account')
    const account = identitySchema.parse(await response.json())
    if (attempt !== active || signal.aborted) return
    active.phase = 'activating'
    activated = await activate({
      credential,
      serverInstanceId: account.serverInstanceId,
      userId: String(account.id),
      username: account.username,
      displayName: account.showName?.trim() || account.username
    })
    if (!activated) lastError = 'failed'
  } catch (error) {
    if (attempt === active) {
      lastError = error instanceof Error && error.message.endsWith(': access_denied') ? 'denied' : 'failed'
    }
  } finally {
    if (credential && !activated) void revokePersonalOAuthCredential(credential).catch(() => undefined)
    if (attempt === active) {
      transport.close()
      attempt = undefined
    }
    active.controller.abort()
  }
}
