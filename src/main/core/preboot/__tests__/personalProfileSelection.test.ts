import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  commitPersonalProfile,
  personalCredentialPath,
  readPersonalProfileSelection,
  recoverPersonalProfileCommit,
  writePersonalCredential,
  writePersonalProfileSelection
} from '../personalProfileSelection'

const guest = { kind: 'guest' } as const
const account = { kind: 'account', serverInstanceId: 'instance', userId: '7' } as const

describe('personal profile selection', () => {
  it('defaults to the legacy guest, reads a committed account, and returns to guest after logout', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'mea-profile-selection-'))
    try {
      const account = { kind: 'account', serverInstanceId: 'instance', userId: '7' } as const
      expect(readPersonalProfileSelection(root)).toEqual({ kind: 'guest' })
      writePersonalProfileSelection(root, account)
      expect(readPersonalProfileSelection(root)).toEqual(account)
      const namedAccount = { ...account, username: 'demo', displayName: 'Demo User' }
      writePersonalProfileSelection(root, namedAccount)
      expect(readPersonalProfileSelection(root)).toEqual(namedAccount)
      writePersonalProfileSelection(root, { kind: 'guest' })
      expect(readPersonalProfileSelection(root)).toEqual({ kind: 'guest' })
    } finally {
      rmSync(root, { recursive: true })
    }
  })

  it('does not treat a corrupt selection as an implicit logout', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'mea-profile-selection-'))
    try {
      writeFileSync(path.join(root, 'personal-profile.json'), '{"version":1,"kind":"account","userId":"../guest"}')
      expect(() => readPersonalProfileSelection(root)).toThrow('Invalid personal profile selection')
    } finally {
      rmSync(root, { recursive: true })
    }
  })

  it('commits credentials with login and retires them only after committing logout', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'mea-profile-commit-'))
    try {
      const encrypted = Buffer.from('test ciphertext')
      const credential = personalCredentialPath(root, account)
      commitPersonalProfile(root, guest, account, encrypted)
      expect(readPersonalProfileSelection(root)).toEqual(account)
      expect(readFileSync(credential)).toEqual(encrypted)

      commitPersonalProfile(root, account, guest)
      expect(readPersonalProfileSelection(root)).toEqual(guest)
      expect(existsSync(credential)).toBe(false)
      expect(existsSync(path.join(root, 'personal-profile-switch.json'))).toBe(false)
    } finally {
      rmSync(root, { recursive: true })
    }
  })

  it('restores the previous ciphertext after an interrupted, uncommitted login', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'mea-profile-recover-'))
    try {
      const credential = personalCredentialPath(root, account)
      const journal = path.join(root, 'personal-profile-switch.json')
      writePersonalCredential(root, account, Buffer.from('old ciphertext'))
      writeFileSync(
        journal,
        JSON.stringify({
          version: 1,
          source: { ...guest, version: 1 },
          target: { ...account, version: 1 },
          hadTargetCredential: true
        })
      )
      renameSync(credential, `${credential}.rollback`)
      writePersonalCredential(root, account, Buffer.from('new ciphertext'))

      recoverPersonalProfileCommit(root)
      expect(readPersonalProfileSelection(root)).toEqual(guest)
      expect(readFileSync(credential, 'utf8')).toBe('old ciphertext')
      expect(existsSync(journal)).toBe(false)
    } finally {
      rmSync(root, { recursive: true })
    }
  })

  it('retries interrupted logout cleanup only after the guest selection was committed', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'mea-profile-recover-'))
    try {
      const credential = personalCredentialPath(root, account)
      const journal = path.join(root, 'personal-profile-switch.json')
      const markLogout = () =>
        writeFileSync(
          journal,
          JSON.stringify({
            version: 1,
            source: { ...account, version: 1 },
            target: { ...guest, version: 1 },
            hadTargetCredential: false
          })
        )
      writePersonalProfileSelection(root, account)
      writePersonalCredential(root, account, Buffer.from('test ciphertext'))

      markLogout()
      recoverPersonalProfileCommit(root)
      expect(existsSync(credential)).toBe(true)
      expect(readPersonalProfileSelection(root)).toEqual(account)

      markLogout()
      writePersonalProfileSelection(root, guest)
      recoverPersonalProfileCommit(root)
      recoverPersonalProfileCommit(root)
      expect(existsSync(credential)).toBe(false)
      expect(readPersonalProfileSelection(root)).toEqual(guest)
    } finally {
      rmSync(root, { recursive: true })
    }
  })
})
