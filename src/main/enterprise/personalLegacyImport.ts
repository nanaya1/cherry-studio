import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, link, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import Database from 'better-sqlite3'

import {
  legacyImportMarker,
  legacyImportPaths,
  recoverPersonalLegacyImport
} from '@main/core/preboot/personalLegacyImportState'
import { type PersonalProfile, resolvePersonalProfileLocation } from '@main/core/preboot/personalProfileLocation'

const databaseRelativePath = path.join('Data', 'cherrystudio.sqlite')

function hasUserContent(root: string): boolean {
  const file = path.join(root, databaseRelativePath)
  if (!existsSync(file)) return false
  const database = new Database(file, { readonly: true, fileMustExist: true })
  try {
    const tables = new Set(
      database
        .prepare<[], { name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table'`)
        .all()
        .map((row) => row.name)
    )
    const contentTables = ['topic', 'agent_session', 'note', 'knowledge_base', 'file_entry', 'mini_app_installation']
    if (contentTables.some((table) => tables.has(table) && database.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get())) {
      return true
    }
    if (
      tables.has('agent') &&
      database.prepare("SELECT 1 FROM agent WHERE json_extract(configuration, '$.builtin_role') IS NULL LIMIT 1").get()
    )
      return true
    return (
      tables.has('assistant') &&
      Boolean(database.prepare('SELECT 1 FROM assistant WHERE builtin_role IS NULL LIMIT 1').get())
    )
  } finally {
    database.close()
  }
}

function claimPath(root: string): string {
  return path.join(root, legacyImportMarker)
}

export function canImportPersonalLegacyData(root: string, target: PersonalProfile): boolean {
  return (
    target.kind === 'account' &&
    !existsSync(claimPath(root)) &&
    existsSync(path.join(root, databaseRelativePath)) &&
    !hasUserContent(resolvePersonalProfileLocation(root, target))
  )
}

export async function stagePersonalLegacyData(root: string, target: PersonalProfile) {
  if (!canImportPersonalLegacyData(root, target)) throw new Error('The legacy data is no longer available to import')
  const destination = resolvePersonalProfileLocation(root, target)
  const journal = { account: path.basename(destination), id: randomUUID(), hadDestination: existsSync(destination) }
  const { stage, backup } = legacyImportPaths(root, journal)
  const marker = claimPath(root)
  const completed = `${marker}.complete-${journal.id}`
  const sourceDbPath = path.join(root, databaseRelativePath)
  const pending = `${marker}.pending-${journal.id}`
  let recorded = false
  const rollback = async () => {
    if (recorded) {
      recoverPersonalLegacyImport(root, { kind: 'guest' })
    } else {
      await rm(stage, { recursive: true, force: true })
      await rm(completed, { force: true })
      await rm(pending, { force: true })
    }
  }

  try {
    await mkdir(stage, { recursive: true })
    await cp(path.join(root, 'Data'), path.join(stage, 'Data'), {
      recursive: true,
      filter: (source) => {
        return source !== sourceDbPath && !source.startsWith(`${sourceDbPath}-`)
      }
    })
    const database = new Database(sourceDbPath, { readonly: true, fileMustExist: true })
    try {
      await database.backup(path.join(stage, databaseRelativePath))
    } finally {
      database.close()
    }
    for (const entry of ['Partitions', 'SpaceIntegrations', 'cache.json']) {
      if (existsSync(path.join(root, entry))) {
        await cp(path.join(root, entry), path.join(stage, entry), { recursive: true })
      }
    }
    await writeFile(completed, journal.account, { flag: 'wx', mode: 0o600, flush: true })
    await writeFile(pending, JSON.stringify(journal), { flag: 'wx', mode: 0o600, flush: true })
    await link(pending, marker)
    recorded = true
    await rm(pending)
    if (journal.hadDestination) await rename(destination, backup)
    await rename(stage, destination)
    return {
      rollback,
      async finish() {
        recoverPersonalLegacyImport(root, target)
      }
    }
  } catch (error) {
    await rollback()
    throw error
  }
}
