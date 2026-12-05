import { createHash } from 'node:crypto'

import { shell } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { cancelPersonalOAuth, getPersonalOAuthStatus, startPersonalOAuth } from '../personalAccountOAuth'

const baseUrl = 'https://cowork.example'
const httpFetch = globalThis.fetch

describe('personal account OAuth', () => {
  beforeEach(() => {
    vi.mocked(shell.openExternal).mockResolvedValue(undefined)
    vi.stubEnv('MAIN_VITE_ORG_SERVER_BASE_URL', baseUrl)
    vi.stubEnv('MAIN_VITE_PERSONAL_OAUTH_CLIENT_ID', 'test-desktop')
  })

  afterEach(() => {
    const active = getPersonalOAuthStatus().attemptId
    if (active) cancelPersonalOAuth(active)
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it.each([undefined, '', '   '])('uses the registered desktop client when the override is %j', async (override) => {
    vi.stubEnv('MAIN_VITE_PERSONAL_OAUTH_CLIENT_ID', override)
    const { authorizationUrl } = await startPersonalOAuth(async () => true)
    expect(new URL(authorizationUrl).searchParams.get('client_id')).toBe('mea-cowork-desktop')
  })

  it('ignores replaced callback state and verifies the user before activating a workspace', async () => {
    const activate = vi.fn(async () => true)
    const first = await startPersonalOAuth(activate)
    const current = await startPersonalOAuth(activate)
    const authorization = new URL(current.authorizationUrl)
    expect(authorization.searchParams.get('client_id')).toBe('test-desktop')
    const redirect = authorization.searchParams.get('redirect_uri')
    if (!redirect) throw new Error('Missing callback URI')
    const tokenFetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementationOnce(async (url, config) => {
        expect(url).toBe(`${baseUrl}/oauth2/token`)
        expect(config?.redirect).toBe('error')
        const params = new URLSearchParams(String(config?.body))
        expect(params.get('code')).toBe('current-code')
        const verifier = params.get('code_verifier')
        expect(createHash('sha256').update(verifier!).digest('base64url')).toBe(
          authorization.searchParams.get('code_challenge')
        )
        return Response.json({
          access_token: 'access',
          refresh_token: 'refresh',
          token_type: 'Bearer',
          expires_in: 900
        })
      })
      .mockImplementationOnce(async (url, config) => {
        expect(url).toBe(`${baseUrl}/api/user/self`)
        expect(new Headers(config?.headers).get('Authorization')).toBe('Bearer access')
        return Response.json({ id: 7, serverInstanceId: 'instance', username: 'user', showName: 'Person' })
      })
    vi.stubGlobal('fetch', tokenFetch)

    const oldResponse = await httpFetch(`${redirect}?code=old-code&state=${first.attemptId}`)
    await oldResponse.text()
    expect(activate).not.toHaveBeenCalled()
    expect(getPersonalOAuthStatus().attemptId).toBe(current.attemptId)

    const currentResponse = await httpFetch(`${redirect}?code=current-code&state=${current.attemptId}`)
    await currentResponse.text()
    await vi.waitFor(() => expect(getPersonalOAuthStatus().phase).toBe('idle'))
    expect(activate).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ serverInstanceId: 'instance', userId: '7', username: 'user', displayName: 'Person' })
    )
  })
})
