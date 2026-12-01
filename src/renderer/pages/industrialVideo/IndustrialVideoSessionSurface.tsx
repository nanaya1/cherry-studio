import type { ReactNode } from 'react'

import { ToolDisplayNamesContext } from '@renderer/components/chat/messages/tools/shared/ToolDisplayNames'
import type { AgentSessionEntity } from '@shared/data/api/schemas/agentSessions'

import { IndustrialVideoTaskSurface } from './IndustrialVideoOrchestratedTask'
import { IndustrialVideoReviewFilesProvider } from './IndustrialVideoReviewFiles'
import IndustrialVideoTaskPanel from './IndustrialVideoTaskPanel'
import { INDUSTRIAL_VIDEO_TOOL_DISPLAY_NAMES } from './industrialVideoToolDisplayNames'

export default function IndustrialVideoSessionSurface({
  session,
  sendMessage,
  executing,
  children
}: {
  session: AgentSessionEntity
  sendMessage: (message: { text: string }) => Promise<boolean>
  executing: boolean
  children: ReactNode
}) {
  return (
    <IndustrialVideoTaskSurface
      sessionId={session.id}
      renderSidePanel
      preview={
        <IndustrialVideoTaskPanel
          sessionId={session.id}
          dedicated
          executing={executing}
          sendMessage={sendMessage}
          resumeStages={(run) =>
            sendMessage({
              text: `继续项目 ${run} 的分镜阶段任务。保存预览、读取审核后停止，等待客户端确认。`
            })
          }
        />
      }>
      <ToolDisplayNamesContext value={INDUSTRIAL_VIDEO_TOOL_DISPLAY_NAMES}>
        <IndustrialVideoReviewFilesProvider workspace={session.workspace.path}>
          {children}
        </IndustrialVideoReviewFilesProvider>
      </ToolDisplayNamesContext>
    </IndustrialVideoTaskSurface>
  )
}
