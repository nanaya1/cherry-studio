import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs'
import path from 'node:path'

import { type PersonalProfile, resolvePersonalProfileLocation } from './personalProfileLocation'

export const legacyImportMarker = 'legacy-data-import.json'

export interface LegacyImportJournal {
  account: string
  id: string
  hadDestination: boolean
}

export function legacyImportPaths(root: string, journal: LegacyImportJournal) {
  const destination = path.join(root, 'PersonalProfiles', journal.account)
  return {
    destination,
    stage: `${destination}.import-${journal.id}`,
    backup: `${destination}.before-import-${journal.id}`
  }
}

function readImportState(root: string): string | LegacyImportJournal | undefined {
  let raw: string
  try {
    raw = readFileSync(path.join(root, legacyImportMarker), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  if (/^[a-f0-9]{64}$/.test(raw)) return raw
  const journal = JSON.parse(raw)
  if (
    typeof journal?.account !== 'string' ||
    !/^[a-f0-9]{64}$/.test(journal.account) ||
    typeof journal.id !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(journal.id) ||
    typeof journal.hadDestination !== 'boolean'
  )
    throw new Error('Invalid personal data import journal')
  return journal
}

export function hasPersonalLegacyRendererImport(root: string, accountRoot: string): boolean {
  const state = readImportState(root)
  return (typeof state === 'string' ? state : state?.account) === path.basename(accountRoot)
}

export function recoverPersonalLegacyImport(root: string, selected: PersonalProfile): void {
  const journal = readImportState(root)
  if (!journal || typeof journal === 'string') return
  const { destination, stage, backup } = legacyImportPaths(root, journal)
  const marker = path.join(root, legacyImportMarker)
  if (resolvePersonalProfileLocation(root, selected) === destination && !existsSync(stage) && existsSync(destination)) {
    // The profile commit selects the durable copy before the marker becomes permanent.
    const completed = `${marker}.complete-${journal.id}`
    if (existsSync(completed)) renameSync(completed, marker)
    rmSync(backup, { recursive: true, force: true })
    return
  }
  if (existsSync(backup)) {
    rmSync(destination, { recursive: true, force: true })
    renameSync(backup, destination)
  } else if (!journal.hadDestination && !existsSync(stage)) {
    rmSync(destination, { recursive: true, force: true })
  }
  rmSync(stage, { recursive: true, force: true })
  rmSync(`${marker}.complete-${journal.id}`, { force: true })
  rmSync(marker, { force: true })
}
