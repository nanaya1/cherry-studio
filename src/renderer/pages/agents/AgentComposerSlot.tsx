import { memo, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { useRightPanelPresentationMaximized } from '@renderer/components/chat/panes/Shell'
import type { ComposerContextValue } from '@renderer/components/composer/ComposerContext'
import ConversationComposerSlot from '@renderer/components/composer/ConversationComposerSlot'
import AgentComposer, {
  type AgentComposerLaunchOptions,
  MissingAgentHomeComposer
} from '@renderer/components/composer/variants/AgentComposer'
import type { GetAgentResponse } from '@renderer/types/agent'
import type { AgentSessionEntity } from '@shared/data/api/schemas/agentSessions'
import type { Model } from '@shared/data/types/model'

import type { AgentChatRuntimeState } from './useAgentChatRuntimeState'

interface AgentComposerSlotProps {
  agentId?: string
  activeAgent?: GetAgentResponse
  activeModel?: Model
  workspaceWarning?: string
  isMultiSelectMode: boolean
  session: AgentSessionEntity
  sessionId: string
  sendMessage: AgentChatRuntimeState['sendMessage']
  beforeSendDraft?: () => Promise<boolean>
  stop: AgentChatRuntimeState['stop']
  isStreaming: boolean
  sendDisabled: boolean
  attachmentOnly?: boolean
  taskBusy?: boolean
  taskStopping?: boolean
  /** MEA:composer-waiting 上层给出的具体阻止原因，透传给 AgentComposer。 */
  blockedReasonOverride?: string
  onAgentChange?: (agentId: string | null) => void | Promise<void>
  agentChanging?: boolean
  onCreateEmptySession?: () => void | Promise<unknown>
  composerContext: ComposerContextValue
  composerLaunchOptions?: AgentComposerLaunchOptions
  editing?: AgentChatRuntimeState['editing']
  editBusy?: boolean
  cancelEditing: () => void
  resendEditedMessage: AgentChatRuntimeState['sendMessage']
}

function AgentComposerSlot({
  agentId,
  activeAgent,
  activeModel,
  workspaceWarning,
  isMultiSelectMode,
  session,
  sessionId,
  sendMessage,
  beforeSendDraft,
  stop,
  isStreaming,
  sendDisabled,
  attachmentOnly,
  taskBusy,
  taskStopping,
  blockedReasonOverride,
  onAgentChange,
  agentChanging,
  onCreateEmptySession,
  composerContext,
  composerLaunchOptions,
  editing,
  editBusy,
  cancelEditing,
  resendEditedMessage
}: AgentComposerSlotProps) {
  const compactWhenSingleLine = useRightPanelPresentationMaximized()
  const { t } = useTranslation()
  const editLaunchOptions = useMemo<AgentComposerLaunchOptions | undefined>(
    () =>
      editing
        ? {
            initialDraft: { text: '', tokens: [] },
            initialParts: editing.parts,
            editing: {
              messageId: editing.messageId,
              onCancel: cancelEditing,
              description: t('agent.edit_resend.warning'),
              sendLabel: t('agent.edit_resend.save')
            }
          }
        : undefined,
    [cancelEditing, editing, t]
  )
  const renderComposer = (isEditing = false) =>
    agentId ? (
      <AgentComposer
        agentId={agentId}
        sessionId={sessionId}
        sessionOverride={session}
        resolvedAgent={activeAgent}
        resolvedModel={activeModel}
        resolvedWorkspaceWarning={workspaceWarning ?? null}
        externalContextControls
        attachmentOnly={attachmentOnly}
        taskBusy={taskBusy}
        taskStopping={taskStopping}
        blockedReasonOverride={blockedReasonOverride}
        forceNarrowLayout={session.featureKind === 'industrial-video'}
        canChangeModel={!isEditing}
        sendMessage={isEditing ? resendEditedMessage : sendMessage}
        beforeSendDraft={isEditing ? undefined : beforeSendDraft}
        stop={stop}
        isStreaming={!isEditing && isStreaming}
        sendDisabled={sendDisabled || (isEditing && (isStreaming || editBusy || !!beforeSendDraft))}
        onCreateEmptySession={isEditing ? undefined : onCreateEmptySession}
        compactWhenSingleLine={compactWhenSingleLine}
        launchOptions={isEditing ? editLaunchOptions : composerLaunchOptions}
      />
    ) : (
      <MissingAgentHomeComposer onAgentChange={onAgentChange} agentChanging={agentChanging} />
    )
  const context: ComposerContextValue = {
    ...composerContext,
    overrides: [
      ...(composerContext.overrides ?? []),
      ...(editing && agentId
        ? [{ id: `edit:${editing.messageId}`, priority: 10, render: () => renderComposer(true) }]
        : [])
    ]
  }

  return <ConversationComposerSlot composerContext={context} fallback={!isMultiSelectMode && renderComposer()} />
}

export default memo(AgentComposerSlot)
