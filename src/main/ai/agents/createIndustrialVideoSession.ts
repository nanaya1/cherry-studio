import { v4 as uuidv4 } from 'uuid'

import { application } from '@application'
import { agentService } from '@data/services/AgentService'
import { agentSessionService } from '@data/services/AgentSessionService'
import type { AgentSessionEntity } from '@shared/data/api/schemas/agentSessions'
import { AGENT_WORKSPACE_TYPE } from '@shared/data/api/schemas/agentWorkspaces'
import type { UniqueModelId } from '@shared/data/types/model'

export function createIndustrialVideoSession(model: UniqueModelId): AgentSessionEntity {
  const sessionId = uuidv4()
  // MEA:industrial-video Persist the shared Agent and the first task atomically.
  const ensured = application.get('DbService').withWriteTx((tx) => {
    const result = agentService.ensureIndustrialVideoAgentTx(tx)
    agentSessionService.createTx(tx, sessionId, {
      agentId: result.id,
      featureKind: 'industrial-video',
      name: '',
      model,
      workspace: { type: AGENT_WORKSPACE_TYPE.SYSTEM }
    })
    return result
  })

  const agent = ensured.created ? agentService.getAgent(ensured.id) : null
  if (agent) agentService.emitAgentCreated(agent)
  agentSessionService.notifyReadModelChange([sessionId], 'membership')
  return agentSessionService.getById(sessionId)
}
