import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { setupTestDatabase } from '@test-helpers/db'
import { describe, expect, it } from 'vitest'

import { agentTable } from '@data/db/schemas/agent'
import { resolvePersonalProfileLocation } from '@main/core/preboot/personalProfileLocation'

import { canImportPersonalLegacyData, stagePersonalLegacyData } from '../personalLegacyImport'

describe('local legacy import', () => {
  const database = setupTestDatabase()

  it('keeps seeded accounts eligible and claims the source only on successful import', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'mea-legacy-import-'))
    try {
      const a = { kind: 'account', serverInstanceId: 'fixture', userId: '7' } as const
      const b = { kind: 'account', serverInstanceId: 'fixture', userId: '8' } as const
      const target = resolvePersonalProfileLocation(root, a)
      await mkdir(path.join(root, 'Data'), { recursive: true })
      await mkdir(path.join(target, 'Data'), { recursive: true })
      await writeFile(path.join(root, 'Data', 'legacy.txt'), 'original content')
      await database.sqlite.backup(path.join(root, 'Data', 'cherrystudio.sqlite'))

      database.db
        .insert(agentTable)
        .values({
          type: 'claude-code',
          name: 'Built-in',
          instructions: '',
          configuration: { builtin_role: 'assistant' },
          orderKey: 'a0'
        })
        .run()
      await database.sqlite.backup(path.join(target, 'Data', 'cherrystudio.sqlite'))

      expect(canImportPersonalLegacyData(root, a)).toBe(true)
      const interrupted = await stagePersonalLegacyData(root, a)
      await interrupted.rollback()
      expect(canImportPersonalLegacyData(root, a)).toBe(true)

      const migration = await stagePersonalLegacyData(root, a)
      await migration.finish()
      await expect(readFile(path.join(target, 'Data', 'legacy.txt'), 'utf8')).resolves.toBe('original content')
      await expect(readFile(path.join(root, 'Data', 'legacy.txt'), 'utf8')).resolves.toBe('original content')
      expect(canImportPersonalLegacyData(root, b)).toBe(false)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
