import { randomUUID } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'

import { loggerService } from '@logger'

import { type PersonalProfile, resolvePersonalProfileLocation } from './personalProfileLocation'

const logger = loggerService.withContext('PersonalProfileSelection')

function selectionPath(dataRoot: string): string {
  return path.join(resolvePersonalProfileLocation(dataRoot, { kind: 'guest' }), 'personal-profile.json')
}

export function readPersonalProfileSelection(dataRoot: string): PersonalProfile {
  let contents: string
  try {
    contents = readFileSync(selectionPath(dataRoot), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'guest' }
    throw error
  }

  return parseProfile(dataRoot, JSON.parse(contents))
}

function parseProfile(dataRoot: string, record: Record<string, unknown>): PersonalProfile {
  if (record?.version === 1 && record.kind === 'guest') return { kind: 'guest' }
  if (
    record?.version !== 1 ||
    record.kind !== 'account' ||
    typeof record.serverInstanceId !== 'string' ||
    typeof record.userId !== 'string'
  ) {
    throw new Error('Invalid personal profile selection')
  }
  const profile: PersonalProfile = {
    kind: 'account',
    serverInstanceId: record.serverInstanceId,
    userId: record.userId,
    ...(typeof record.username === 'string' && record.username.trim() && { username: record.username.trim() }),
    ...(typeof record.displayName === 'string' &&
      record.displayName.trim() && { displayName: record.displayName.trim() })
  }
  resolvePersonalProfileLocation(dataRoot, profile)
  return profile
}

export function writePersonalProfileSelection(dataRoot: string, profile: PersonalProfile): void {
  resolvePersonalProfileLocation(dataRoot, profile)
  writeAtomicFile(selectionPath(dataRoot), JSON.stringify({ version: 1, ...profile }))
}

export function personalCredentialPath(dataRoot: string, profile: PersonalProfile): string {
  return path.join(resolvePersonalProfileLocation(dataRoot, profile), 'personal-session.enc')
}

export function writePersonalCredential(dataRoot: string, profile: PersonalProfile, encrypted: Buffer): void {
  const target = personalCredentialPath(dataRoot, profile)
  mkdirSync(path.dirname(target), { recursive: true })
  writeAtomicFile(target, encrypted)
}

function commitJournalPath(dataRoot: string): string {
  return path.join(dataRoot, 'personal-profile-switch.json')
}

export function recoverPersonalProfileCommit(dataRoot: string, allowDeferredCleanup = false): void {
  const file = commitJournalPath(dataRoot)
  let raw: string
  try {
    raw = readFileSync(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  const journal = JSON.parse(raw)
  if (journal?.version !== 1 || typeof journal.hadTargetCredential !== 'boolean') {
    throw new Error('Invalid personal profile switch journal')
  }
  const source = parseProfile(dataRoot, journal.source)
  const target = parseProfile(dataRoot, journal.target)
  if (source.kind === target.kind) throw new Error('Invalid personal profile switch direction')

  const selected = resolvePersonalProfileLocation(dataRoot, readPersonalProfileSelection(dataRoot))
  const committed = selected === resolvePersonalProfileLocation(dataRoot, target)
  if (!committed && selected !== resolvePersonalProfileLocation(dataRoot, source)) {
    throw new Error('Personal profile switch journal does not match the selected space')
  }

  try {
    if (target.kind === 'account') {
      const credential = personalCredentialPath(dataRoot, target)
      const backup = `${credential}.rollback`
      if (committed) rmSync(backup, { force: true })
      else if (journal.hadTargetCredential) {
        if (existsSync(backup)) renameSync(backup, credential)
      } else {
        rmSync(credential, { force: true })
      }
    } else if (committed) {
      rmSync(personalCredentialPath(dataRoot, source), { force: true })
    }
    rmSync(file, { force: true })
  } catch (error) {
    if (!allowDeferredCleanup || !committed) throw error
    logger.warn('Personal profile credential cleanup deferred', error as Error)
  }
}

export function commitPersonalProfile(
  dataRoot: string,
  source: PersonalProfile,
  target: PersonalProfile,
  encrypted?: Buffer
): void {
  if (source.kind === target.kind || (target.kind === 'account' && !encrypted)) {
    throw new Error('Invalid personal profile switch')
  }
  recoverPersonalProfileCommit(dataRoot)
  if (
    resolvePersonalProfileLocation(dataRoot, readPersonalProfileSelection(dataRoot)) !==
    resolvePersonalProfileLocation(dataRoot, source)
  ) {
    throw new Error('Selected data space changed before commit')
  }
  const targetCredential = target.kind === 'account' ? personalCredentialPath(dataRoot, target) : undefined
  const hadTargetCredential = targetCredential !== undefined && existsSync(targetCredential)
  writeAtomicFile(
    commitJournalPath(dataRoot),
    JSON.stringify({
      version: 1,
      source: { ...source, version: 1 },
      target: { ...target, version: 1 },
      hadTargetCredential
    })
  )
  try {
    if (targetCredential && encrypted) {
      if (hadTargetCredential) renameSync(targetCredential, `${targetCredential}.rollback`)
      writePersonalCredential(dataRoot, target, encrypted)
    }
    writePersonalProfileSelection(dataRoot, target)
  } finally {
    // The selection file determines whether recovery finishes or rolls back the credential change.
    try {
      recoverPersonalProfileCommit(dataRoot)
    } catch (error) {
      logger.warn('Personal profile credential cleanup deferred', error as Error)
    }
  }
}

function writeAtomicFile(target: string, data: string | Buffer): void {
  const temporary = `${target}.${randomUUID()}.tmp`
  const fd = openSync(temporary, 'wx', 0o600)
  let committed = false
  try {
    try {
      writeFileSync(fd, data)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(temporary, target)
    committed = true
  } finally {
    if (!committed) rmSync(temporary, { force: true })
  }
}
