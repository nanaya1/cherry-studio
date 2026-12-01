import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { readPersonalProfileSelection, writePersonalProfileSelection } from '../personalProfileSelection'
import { PersonalProfileSwitch } from '../personalProfileSwitch'

const target = { kind: 'account', serverInstanceId: 'instance', userId: '7' } as const
let root: string

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'mea-personal-switch-'))
})

afterEach(() => {
  rmSync(root, { recursive: true })
})

describe('PersonalProfileSwitch', () => {
  it('keeps the guest selected until teardown and target startup complete', async () => {
    const stopped = Promise.withResolvers<{ clean: boolean }>()
    const enteredTeardown = Promise.withResolvers<void>()
    const enteringTarget = Promise.withResolvers<void>()
    const targetReady = Promise.withResolvers<void>()
    const coordinator = new PersonalProfileSwitch({
      confirmSwitch: async () => true,
      stopCurrentProfile: () => {
        enteredTeardown.resolve()
        return stopped.promise
      },
      commitSelection: (profile) => writePersonalProfileSelection(root, profile),
      activateProfile: async (_, commit) => {
        enteringTarget.resolve()
        await targetReady.promise
        commit()
      },
      recoverSource: async () => 'recovered'
    })

    const result = coordinator.switchTo(target)
    await enteredTeardown.promise
    expect(readPersonalProfileSelection(root)).toEqual({ kind: 'guest' })
    await expect(coordinator.switchTo(target)).resolves.toBe('busy')
    stopped.resolve({ clean: true })
    await enteringTarget.promise
    expect(readPersonalProfileSelection(root)).toEqual({ kind: 'guest' })
    targetReady.resolve()
    await expect(result).resolves.toBe('updated')
    expect(readPersonalProfileSelection(root)).toEqual(target)
  })

  it('does not commit or activate after a failed teardown', async () => {
    const activateProfile = vi.fn()
    const coordinator = new PersonalProfileSwitch({
      confirmSwitch: async () => true,
      stopCurrentProfile: async () => ({ clean: false }),
      commitSelection: (profile) => writePersonalProfileSelection(root, profile),
      activateProfile,
      recoverSource: async () => 'recovered'
    })

    await expect(coordinator.switchTo(target)).rejects.toThrow('did not stop cleanly')
    expect(readPersonalProfileSelection(root)).toEqual({ kind: 'guest' })
    expect(activateProfile).not.toHaveBeenCalled()
  })

  it('lets the user cancel before stopping work and retry the switch later', async () => {
    const stopCurrentProfile = vi.fn(async () => ({ clean: true }))
    const coordinator = new PersonalProfileSwitch({
      confirmSwitch: vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValueOnce(true),
      stopCurrentProfile,
      commitSelection: (profile) => writePersonalProfileSelection(root, profile),
      activateProfile: async (_, commit) => commit(),
      recoverSource: async () => 'recovered'
    })
    await expect(coordinator.switchTo(target)).resolves.toBe('cancelled')
    expect(stopCurrentProfile).not.toHaveBeenCalled()
    expect(readPersonalProfileSelection(root)).toEqual({ kind: 'guest' })
    await expect(coordinator.switchTo(target)).resolves.toBe('updated')
  })

  it('restores the previous space when target activation fails before commit', async () => {
    const previous = readPersonalProfileSelection(root)
    const error = new Error('Target database failed to initialize')
    const recoverSource = vi.fn(async () => {
      expect(readPersonalProfileSelection(root)).toEqual(previous)
      return 'recovered' as const
    })
    const coordinator = new PersonalProfileSwitch({
      confirmSwitch: async () => true,
      stopCurrentProfile: async () => ({ clean: true }),
      commitSelection: (profile) => writePersonalProfileSelection(root, profile),
      activateProfile: async () => {
        throw error
      },
      recoverSource
    })
    await expect(coordinator.switchTo(target)).resolves.toBe('recovered')
    expect(recoverSource).toHaveBeenCalledWith(error)
  })
})
