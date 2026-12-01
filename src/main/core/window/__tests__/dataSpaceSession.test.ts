import path from 'node:path'

import { expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => {
  const fromPath = vi.fn((root: string) => ({ storagePath: root }))
  const fromPartition = vi.fn((name: string) => ({ name }))
  return { defaultSession: { storagePath: 'original' }, fromPath, fromPartition }
})

vi.mock('electron', () => ({ session: electron }))

import { getDataSpaceSession, getScopedDataSpaceSession, selectDataSpaceSessions } from '../dataSpaceSession'

it('keeps sessions scoped while reusing the original Electron context on return', () => {
  const guest = path.resolve('guest')
  const account = path.join(guest, 'PersonalProfiles', 'account')
  const secondAccount = path.join(guest, 'PersonalProfiles', 'other-account')
  expect(getDataSpaceSession()).toBe(electron.defaultSession)
  expect(getScopedDataSpaceSession('persist:webview')).toBeUndefined()

  selectDataSpaceSessions(account, guest)
  expect(getDataSpaceSession()).toEqual({ storagePath: account })
  expect(getDataSpaceSession('persist:webview')).toEqual({
    storagePath: path.join(account, 'Partitions', 'webview')
  })
  expect(getDataSpaceSession('persist:miniapp:com.example.demo')).toEqual({
    storagePath: path.join(account, 'Partitions', 'miniapp%3Acom.example.demo')
  })
  expect(() => getDataSpaceSession('persist:../webview')).toThrow('Unsupported data-space partition')
  getDataSpaceSession('private')
  const firstPartition = electron.fromPartition.mock.lastCall?.[0]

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
})
