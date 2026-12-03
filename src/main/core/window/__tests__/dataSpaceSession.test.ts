import path from 'node:path'

import { expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => {
  const scopedFetch = vi.fn()
  const fromPath = vi.fn((root: string) => ({ storagePath: root, fetch: scopedFetch }))
  const fromPartition = vi.fn((name: string) => ({ name }))
  return { defaultSession: { storagePath: 'original' }, fromPath, fromPartition, scopedFetch, netFetch: vi.fn() }
})

vi.mock('electron', () => ({ session: electron, net: { fetch: electron.netFetch } }))

import {
  fetchFromDataSpace,
  getDataSpaceSession,
  getScopedDataSpaceSession,
  selectDataSpaceSessions
} from '../dataSpaceSession'

it('keeps sessions scoped while reusing the original Electron context on return', () => {
  const guest = path.resolve('guest')
  const account = path.join(guest, 'PersonalProfiles', 'account')
  const secondAccount = path.join(guest, 'PersonalProfiles', 'other-account')
  expect(getDataSpaceSession()).toBe(electron.defaultSession)
  expect(getScopedDataSpaceSession('persist:webview')).toBeUndefined()

  selectDataSpaceSessions(account, guest)
  expect(getDataSpaceSession()).toMatchObject({ storagePath: account })
  expect(getDataSpaceSession('persist:webview')).toMatchObject({
    storagePath: path.join(account, 'Partitions', 'webview')
  })
  expect(getDataSpaceSession('persist:miniapp:com.example.demo')).toMatchObject({
    storagePath: path.join(account, 'Partitions', 'miniapp%3Acom.example.demo')
  })
  expect(() => getDataSpaceSession('persist:../webview')).toThrow('Unsupported data-space partition')
  getDataSpaceSession('private')
  const firstPartition = electron.fromPartition.mock.lastCall?.[0]
  void fetchFromDataSpace('https://fixture.invalid')
  expect(electron.scopedFetch).toHaveBeenCalledWith('https://fixture.invalid')
  expect(electron.netFetch).not.toHaveBeenCalled()

  selectDataSpaceSessions(secondAccount, account)
  getDataSpaceSession('private')
  expect(electron.fromPartition.mock.lastCall?.[0]).not.toBe(firstPartition)
  expect(electron.fromPartition.mock.lastCall?.[0]).not.toMatch(/^persist:/)

  selectDataSpaceSessions(guest, secondAccount)
  expect(getDataSpaceSession()).toBe(electron.defaultSession)
  expect(getScopedDataSpaceSession()).toBeUndefined()
  getDataSpaceSession('persist:webview')
  expect(electron.fromPartition.mock.lastCall).toEqual(['persist:webview'])
  expect(electron.fromPath.mock.calls.map(([root]) => root)).not.toContain(guest)
  void fetchFromDataSpace('https://fixture.invalid')
  expect(electron.netFetch).toHaveBeenCalledWith('https://fixture.invalid')
})
