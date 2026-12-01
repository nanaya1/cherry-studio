import type { IpcMessageEvent, WebviewTag } from 'electron'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { WebviewHost } from '@renderer/components/WebviewHost'
import { ipcApi, useIpcOn } from '@renderer/ipc'
import {
  INDUSTRIAL_VIDEO_WORKBENCH_BRIDGE_CHANNEL as channel,
  INDUSTRIAL_VIDEO_WORKBENCH_MESSAGE_TYPE as messageType,
  type IndustrialVideoWorkbenchDirtyQueryResponse,
  type IndustrialVideoWorkbenchRequest
} from '@shared/utils/industrialVideoWorkbench'

import { IndustrialVideoWorkbenchBridge } from './industrialVideoWorkbenchBridge'
import { getResumeStages } from './industrialVideoWorkbenchResumeBridge'

export default function IndustrialVideoWorkbenchGuest({
  sessionId,
  run,
  url
}: {
  sessionId: string
  run: string
  url: string
}) {
  const { t } = useTranslation()
  const [webview, setWebview] = useState<WebviewTag | null>(null)
  const [bridge, setBridge] = useState<IndustrialVideoWorkbenchBridge>()
  const [loadError, setLoadError] = useState('')

  useIpcOn('industrial_video.workbench_dirty_query', (query) => {
    if (!bridge || query.sessionId !== sessionId || query.run !== run) return
    void bridge
      .queryFreshDirty(query.requestId)
      .then((dirty) => ipcApi.request('industrial_video.workbench_dirty_answer', { ...query, dirty }))
      .catch(() => undefined)
  })

  useEffect(() => {
    if (!webview) return
    const activeBridge = new IndustrialVideoWorkbenchBridge({
      sessionId,
      run,
      coworkReviewGet: () => ipcApi.request('industrial_video.cowork_review_get', { sessionId, run }),
      coworkReviewConfirm: (reviewVersion, action) =>
        ipcApi.request('industrial_video.cowork_review_confirm', {
          sessionId,
          run,
          expectedReviewVersion: reviewVersion,
          action
        }),
      getResumeStages: () => getResumeStages(sessionId, run)
    })
    activeBridge.attachWebview(webview)
    setBridge(activeBridge)
    let alive = true
    const init = () => {
      void Promise.resolve()
        .then(() => webview.send(channel, { type: messageType.init, sessionId, run }))
        .catch(() => undefined)
    }
    const handleMessage = (event: IpcMessageEvent) => {
      if (event.channel !== channel) return
      const request = event.args[0] as
        | IndustrialVideoWorkbenchRequest
        | IndustrialVideoWorkbenchDirtyQueryResponse
        | undefined
      if (!request || typeof request.requestId !== 'string') return
      if (request.type === messageType.dirtyQueryResponse) {
        activeBridge.answerDirtyQuery(request)
        return
      }
      if (request.type !== messageType.getSnapshot && request.type !== messageType.regenerateStoryboard) return
      const result =
        request.type === messageType.getSnapshot
          ? activeBridge.getSnapshot(request)
          : activeBridge.regenerateStoryboard(request)
      void result
        .then((response) => {
          if (alive)
            void webview.send(channel, { type: messageType.response, requestId: request.requestId, ...response })
        })
        .catch(() => undefined)
    }
    webview.addEventListener('dom-ready', init)
    webview.addEventListener('ipc-message', handleMessage)
    init()
    return () => {
      alive = false
      activeBridge.invalidate()
      webview.removeEventListener('dom-ready', init)
      webview.removeEventListener('ipc-message', handleMessage)
    }
  }, [webview, sessionId, run])

  return (
    <>
      {loadError && (
        <p role="alert" className="p-4 text-error">
          {loadError}
        </p>
      )}
      <WebviewHost
        id={`industrial-video-workbench:${sessionId}`}
        src={url}
        partition={`industrial-video-workbench:${sessionId}:${run}`}
        ariaLabel={t('industrial_video.workbench.embedded_label')}
        testId="industrial-video-workbench-guest"
        className={loadError ? 'hidden' : 'h-full w-full'}
        onWebviewChange={setWebview}
        onDidFailLoad={({ isMainFrame, errorCode, errorDescription }) => {
          if (isMainFrame && errorCode !== -3) setLoadError(`${errorDescription} (${errorCode})`)
        }}
        onDidFinishLoad={() => setLoadError('')}
      />
    </>
  )
}
