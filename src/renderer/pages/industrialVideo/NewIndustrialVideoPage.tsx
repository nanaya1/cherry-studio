import { Link, useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { cacheService } from '@data/CacheService'
import { dataApiService } from '@data/DataApiService'
import { useQuery } from '@renderer/data/hooks/useDataApi'
import { ipcApi } from '@renderer/ipc'
import type { CacheIndustrialVideoDraft } from '@shared/data/cache/cacheValueTypes'

import { NEW_INDUSTRIAL_VIDEO_DRAFT_KEY } from './IndustrialVideoComposer'
import IndustrialVideoPage from './IndustrialVideoPage'

export default function NewIndustrialVideoPage() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const pendingSession = useRef<{ id: string; modelId: string } | null>(null)
  const [configured, setConfigured] = useState(false)
  useEffect(() => {
    let active = true
    void ipcApi
      .request('industrial_video.config_status')
      .then((status) => {
        if (active) setConfigured(status.configured)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])
  const { data } = useQuery('/agent-sessions', {
    query: { featureKind: 'industrial-video', limit: 50, sortBy: 'lastActivityAt', sortOrder: 'desc' }
  })
  const ensureSession = useCallback(async (draft: CacheIndustrialVideoDraft) => {
    if (!draft.modelId) throw new Error('industrial_video.select_model')
    if (!pendingSession.current) {
      const result = await ipcApi.request('ai.agent.industrial_video_session.create', { modelId: draft.modelId })
      pendingSession.current = { id: result.sessionId, modelId: draft.modelId }
    } else if (pendingSession.current.modelId !== draft.modelId) {
      await dataApiService.patch(`/agent-sessions/${pendingSession.current.id}`, { body: { model: draft.modelId } })
      pendingSession.current.modelId = draft.modelId
    }
    const { id } = pendingSession.current
    cacheService.setPersist(`industrial_video.session_draft.${id}`, draft)
    return id
  }, [])
  const openSession = useCallback(
    (sessionId: string) => {
      cacheService.deletePersist(NEW_INDUSTRIAL_VIDEO_DRAFT_KEY)
      pendingSession.current = null
      void navigate({
        // to: '/app/agents/industrial-video',
        to: '/app/agents',
        search: { sessionId },
        replace: true
      })
    },
    [navigate]
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1">
        <IndustrialVideoPage ensureSession={configured ? ensureSession : undefined} onSessionCreated={openSession} />
      </div>
      {Boolean(data?.items?.length) && (
        <details className="max-h-[30%] overflow-auto border-t border-border px-6 py-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground">{t('workspace.history.agentTasks')}</summary>
          <ul className="mt-2 space-y-1">
            {data?.items.map((session) => (
              <li key={session.id}>
                <Link
                  to="/app/agents"
                  search={{ sessionId: session.id }}
                  className="block rounded-md px-2 py-1.5 hover:bg-accent">
                  {session.name || t('industrial_video.title')}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
