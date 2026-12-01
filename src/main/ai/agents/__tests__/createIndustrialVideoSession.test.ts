import { setupTestDatabase } from '@test-helpers/db'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { agentTable } from '@data/db/schemas/agent'
import { agentWorkspaceTable } from '@data/db/schemas/agentWorkspace'
import { pinTable } from '@data/db/schemas/pin'
import { userModelTable } from '@data/db/schemas/userModel'
import { userProviderTable } from '@data/db/schemas/userProvider'
import { agentService } from '@data/services/AgentService'
import { agentSessionService } from '@data/services/AgentSessionService'

import { createIndustrialVideoSession } from '../createIndustrialVideoSession'

vi.mock('@data/dataApiDataChange', () => ({ notifyDataApiDataChange: vi.fn() }))

describe('industrial video session creation', () => {
  const dbh = setupTestDatabase()
  const firstModel = 'anthropic::claude-sonnet-4-5' as const
  const secondModel = 'anthropic::claude-opus-4-5' as const

  beforeEach(() => {
    dbh.db.insert(userProviderTable).values({ providerId: 'anthropic', name: 'Anthropic', orderKey: 'a0' }).run()
    dbh.db
      .insert(userModelTable)
      .values(
        [firstModel, secondModel].map((id, index) => ({
          id,
          providerId: 'anthropic',
          modelId: id.split('::')[1],
          name: id,
          capabilities: [],
          supportsStreaming: true,
          orderKey: `a${index}`
        }))
      )
      .run()
  })

  it('reuses the persisted dedicated Agent with independent models and workspaces', async () => {
    const [first, second] = await Promise.all([
      Promise.resolve().then(() => createIndustrialVideoSession(firstModel)),
      Promise.resolve().then(() => createIndustrialVideoSession(secondModel))
    ])

    expect(first).toMatchObject({ featureKind: 'industrial-video', model: firstModel, workspace: { type: 'system' } })
    expect(second).toMatchObject({ featureKind: 'industrial-video', model: secondModel, workspace: { type: 'system' } })
    expect(first.agentId).toBe(second.agentId)
    expect(first.id).not.toBe(second.id)
    expect(first.workspaceId).not.toBe(second.workspaceId)
    expect(dbh.db.select().from(agentTable).all()).toHaveLength(1)

    expect(agentSessionService.update(first.id, { model: null }).model).toBeNull()
    expect(agentSessionService.getById(second.id).model).toBe(secondModel)
    expect(agentService.listAgents().agents).toEqual([])
    expect(agentSessionService.getLatestActive()).toBeNull()
    expect(agentSessionService.listByCursor({ scope: 'ordinary', featureKind: 'industrial-video' }).items).toHaveLength(
      2
    )
    expect(() =>
      agentSessionService.create({ agentId: first.agentId!, name: '', workspace: { type: 'system' } })
    ).toThrow()
  })

  it('rolls back the Agent and workspace when the first session has a missing model', () => {
    expect(() => createIndustrialVideoSession('anthropic::missing')).toThrow()
    expect(dbh.db.select().from(agentTable).all()).toEqual([])
    expect(dbh.db.select().from(agentWorkspaceTable).all()).toEqual([])
  })

  it('lists pinned industrial video tasks with ordinary tasks and keeps the ordinary default session', () => {
    dbh.db
      .insert(agentTable)
      .values({ id: 'general-agent', type: 'claude-code', name: 'Assistant', instructions: '', orderKey: 'a0' })
      .run()
    const ordinary = agentSessionService.create({
      agentId: 'general-agent',
      name: '普通任务',
      workspace: { type: 'system' }
    })
    const video = createIndustrialVideoSession(firstModel)
    const anotherVideo = createIndustrialVideoSession(secondModel)
    dbh.db
      .insert(pinTable)
      .values({ id: 'video-task-pin', entityType: 'session', entityId: video.id, orderKey: 'a0' })
      .run()

    const pinnedPage = agentSessionService.listByCursor({ scope: 'ordinary', limit: 1 })
    expect(pinnedPage.items.map((session) => session.id)).toEqual([video.id])
    expect(pinnedPage.nextCursor).toBeDefined()
    const ordinaryPage = agentSessionService.listByCursor({
      scope: 'ordinary',
      limit: 2,
      cursor: pinnedPage.nextCursor
    })
    expect(ordinaryPage.items.map((session) => session.id)).toEqual([anotherVideo.id, ordinary.id])
    expect(agentSessionService.getLatestActive()?.id).toBe(ordinary.id)
  })
})
