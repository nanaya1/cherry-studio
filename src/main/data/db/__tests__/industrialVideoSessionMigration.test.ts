import { resolve } from 'node:path'

import { setupTestDatabase } from '@test-helpers/db'
import { describe, expect, it } from 'vitest'

import { applyMigrations } from '@data/db/applyMigrations'

describe('industrial video session migrate-forward', () => {
  const dbh = setupTestDatabase({ beforeMigration: '0034_upstream_v2_2_3' })

  it('restores a legacy video marker through the 2.2.3 session table rebuild', () => {
    dbh.sqlite.exec(`
      ALTER TABLE agent_session ADD feature_kind text DEFAULT 'general' NOT NULL;
      INSERT INTO agent (id, type, name, instructions, configuration, order_key, created_at, updated_at)
      VALUES ('legacy-video', 'claude-code', 'Legacy video', '', '{"internal_kind":"industrial-video"}', 'a0', 1, 1),
             ('general-agent', 'claude-code', 'General Agent', '', '{}', 'a1', 1, 1);
      INSERT INTO agent_workspace (id, name, path, type, order_key, created_at, updated_at)
      VALUES ('video-workspace', 'Video', '/video', 'system', 'a0', 1, 1),
             ('general-workspace', 'General', '/general', 'system', 'a1', 1, 1);
      INSERT INTO agent_session (id, agent_id, workspace_id, name, feature_kind, order_key, last_activity_at, created_at, updated_at)
      VALUES ('video-session', 'legacy-video', 'video-workspace', 'Video', 'industrial-video', 'a0', 1, 1, 1),
             ('general-session', 'general-agent', 'general-workspace', 'General', 'general', 'a1', 1, 1, 1);
    `)

    applyMigrations(dbh.db, resolve('migrations/sqlite-drizzle'))
    expect(
      dbh.sqlite.prepare('SELECT id, agent_id, workspace_id, feature_kind FROM agent_session ORDER BY id').all()
    ).toEqual([
      { id: 'general-session', agent_id: 'general-agent', workspace_id: 'general-workspace', feature_kind: 'general' },
      {
        id: 'video-session',
        agent_id: 'legacy-video',
        workspace_id: 'video-workspace',
        feature_kind: 'industrial-video'
      }
    ])
    expect(dbh.sqlite.pragma('foreign_key_check')).toEqual([])
  })
})
